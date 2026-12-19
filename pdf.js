let pages = [],
  sourceDoc = null;
const { PDFDocument, PDFName, PDFRawStream, PDFNumber } = PDFLib;
const key = PDFName.of;
function resetPages() {
  sourceDoc?.destroy();
  sourceDoc = null;
  pages = [];
  $("pages").replaceChildren();
  $("pages").hidden = true;
}
function pdfStats() {
  const rate = 100 * (1 - output.blob.size / file.size);
  return (
    input.count +
    " → " +
    output.count +
    " " +
    translate("صفحه|pages") +
    " · " +
    file.size.toLocaleString("en") +
    " → " +
    output.blob.size.toLocaleString("en") +
    " B · " +
    Math.abs(rate).toFixed(1) +
    "% " +
    translate(rate >= 0 ? "کاهش|reduction" : "افزایش|increase")
  );
}
function listPages() {
  $("pages").hidden = !pages.length;
  $("empty").hidden = !!pages.length;
  $("pages").replaceChildren();
  pages.forEach((p, index) => {
    const el = document.createElement("div");
    el.className = "page";
    const img = new Image();
    img.src = p.thumb;
    img.alt = String(index + 1);
    img.style.transform = "rotate(" + p.angle + "deg)";
    img.style.width = "120px";
    const controls = document.createElement("div");
    function button(icon, title, fn) {
      const b = document.createElement("button");
      b.textContent = icon;
      b.dataset.tTitle = title;
      b.title = translate(title);
      b.setAttribute("aria-label", b.title);
      b.onclick = () => {
        fn();
        if (!pages.length) {
          resetPages();
          file = input = null;
        } else if (mode === "book") bookInfo();
        listPages();
        change();
      };
      controls.append(b);
    }
    if (mode === "book") {
      if (index)
        button("↑", "بالا|Move up", () =>
          pages.splice(index - 1, 0, ...pages.splice(index, 1)),
        );
      if (index < pages.length - 1)
        button("↓", "پایین|Move down", () =>
          pages.splice(index + 1, 0, ...pages.splice(index, 1)),
        );
      button("↻", "چرخش|Rotate", () => (p.angle = (p.angle + 90) % 360));
      button("×", "حذف|Remove", () => pages.splice(index, 1));
    }
    el.append(index + 1 + " / " + pages.length + " · " + p.name, img, controls);
    $("pages").append(el);
  });
}
function bookInfo() {
  input = { count: pages.length };
  file = {
    size: pages.reduce((s, p) => s + p.file.size, 0),
    name: "photos.pdf",
  };
}
let sharedWorker;
async function openPdf(bytes) {
  reader.GlobalWorkerOptions.workerPort ??= new Worker(
    reader.GlobalWorkerOptions.workerSrc,
  );
  sharedWorker ??= new reader.PDFWorker({
    port: reader.GlobalWorkerOptions.workerPort,
  });
  const task = reader.getDocument({
    worker: sharedWorker,
    data: bytes,
    isEvalSupported: false,
    useWasm: false,
    useWorkerFetch: false,
    isOffscreenCanvasSupported: false,
    stopAtErrors: true,
    maxImageSize: 16000000,
    disableFontFace: false,
  });
  try {
    const doc = await task.promise;
    doc.destroy = () => task.destroy();
    return doc;
  } catch (e) {
    await task.destroy();
    throw e;
  }
}
async function renderPage(doc, index, edge) {
  const page = await doc.getPage(index + 1);
  const view = page.getViewport({ scale: 1 });
  const vp = page.getViewport({
    scale: edge / Math.max(view.width, view.height),
  });
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(vp.width));
  c.height = Math.max(1, Math.round(vp.height));
  await page.render({ canvasContext: c.getContext("2d"), viewport: vp })
    .promise;
  page.cleanup();
  return { canvas: c, w: view.width, h: view.height };
}
function raster(image, edge, angle = 0, gray = false) {
  const swap = angle % 180,
    w = swap ? image.height : image.width,
    h = swap ? image.width : image.height;
  const scale = Math.min(1, edge / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: gray });
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    image,
    (-image.width * scale) / 2,
    (-image.height * scale) / 2,
    image.width * scale,
    image.height * scale,
  );
  if (gray) grayscale(ctx, canvas.width, canvas.height);
  return canvas;
}
async function readPages(files) {
  const job = ++id,
    book = mode === "book";
  busy = false;
  clearResult();
  if (!book) {
    resetPages();
    input = file = null;
    listPages();
  }
  status("reading");
  try {
    if (!book && files.length !== 1) throw "one";
    if (
      (book ? pages.length + files.length > 12 : false) ||
      files.reduce((s, f) => s + f.size, book ? file?.size || 0 : 0) > 30000000
    )
      throw "cap";
    const added = [];
    if (book) {
      for (const f of files) {
        imageEngine(true)(await f.arrayBuffer());
        const bitmap = await createImageBitmap(f);
        added.push({
          name: f.name,
          file: f,
          angle: 0,
          thumb: raster(bitmap, 240).toDataURL("image/jpeg"),
        });
        bitmap.close();
        if (job !== id) return;
      }
      pages.push(...added);
      bookInfo();
    } else {
      const f = files[0],
        bytes = new Uint8Array(await f.arrayBuffer());
      if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-")
        throw "pdfBad";
      const parsed = await PDFDocument.load(bytes, { updateMetadata: false });
      for (const [, obj] of parsed.context.enumerateIndirectObjects()) {
        if (
          obj instanceof PDFRawStream &&
          String(obj.dict.get(key("Subtype"))) === "/Image"
        ) {
          const pixels =
            Number(String(obj.dict.lookup(key("Width")))) *
            Number(String(obj.dict.lookup(key("Height"))));
          if (!pixels || pixels > 16000000) throw "large";
        }
      }
      if (
        parsed.catalog.has(key("AcroForm")) ||
        parsed.context
          .enumerateIndirectObjects()
          .some(
            ([, o]) =>
              o instanceof PDFLib.PDFDict &&
              (o.has(key("ByteRange")) || String(o.get(key("FT"))) === "/Sig"),
          )
      )
        throw "pdfBad";
      if (!parsed.getPageCount() || parsed.getPageCount() > 30) throw "cap";
      const doc = await openPdf(bytes);
      try {
        for (let i = 0; i < doc.numPages; i++) {
          const { canvas } = await renderPage(doc, i, 260);
          if (job !== id) {
            doc.destroy();
            return;
          }
          added.push({
            name: f.name,
            angle: 0,
            thumb: canvas.toDataURL("image/jpeg"),
          });
        }
      } catch (e) {
        doc.destroy();
        throw e;
      }
      sourceDoc = doc;
      pages = added;
      file = f;
      input = { count: pages.length };
    }
    listPages();
    status();
    render();
  } catch (e) {
    if (job === id) {
      status(messages[e] ? e : "pdfBad");
      render();
    }
  }
}
async function jpg(canvas, q) {
  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", q),
  );
  return new Uint8Array(await blob.arrayBuffer());
}
// Keep masks and streams with custom decode rules unchanged.
async function structural(job, cap) {
  const doc = await PDFDocument.load(await file.arrayBuffer(), {
    updateMetadata: false,
  });
  const images = [];
  const objects = doc.context.enumerateIndirectObjects();
  const masks = new Set();
  for (const [, obj] of objects) {
    if (!(obj instanceof PDFRawStream)) continue;
    for (const k of ["Mask", "SMask"]) masks.add(obj.dict.get(key(k)));
  }
  for (const [ref, obj] of objects) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict,
      get = (k) => String(d.get(key(k)));
    if (
      get("Subtype") !== "/Image" ||
      get("Filter") !== "/DCTDecode" ||
      masks.has(ref) ||
      !["/DeviceRGB", "/DeviceGray"].includes(get("ColorSpace")) ||
      get("BitsPerComponent") !== "8" ||
      ["Mask", "SMask", "Decode", "DecodeParms"].some((k) => d.has(key(k)))
    )
      continue;
    images.push({ ref, d, bytes: obj.contents });
  }
  let bytes = await doc.save();
  if (bytes.length <= cap) return bytes;
  if (!images.length) throw "pdfFail";
  for (const [edge, q] of [
    [8192, 0.88],
    [8192, 0.68],
    [2400, 0.48],
    [1600, 0.55],
    [1200, 0.5],
    [900, 0.48],
    [650, 0.45],
  ]) {
    for (const { ref, d, bytes } of images) {
      if (job !== id) throw "cancel";
      let bitmap;
      try {
        if (imageEngine(true)(bytes.slice().buffer) !== "JPEG") continue;
        // A PDF positions the raw stream itself. Never apply JPEG EXIF rotation.
        const part = new Blob([bytes], { type: "image/jpeg" });
        try {
          bitmap = await createImageBitmap(part, { imageOrientation: "none" });
        } catch (error) {
          if (!(error instanceof TypeError)) throw error;
          if (new TextDecoder("latin1").decode(bytes).includes("Exif\0\0"))
            continue;
          bitmap = await createImageBitmap(part);
        }
        if (
          bitmap.width !== Number(String(d.get(key("Width")))) ||
          bitmap.height !== Number(String(d.get(key("Height"))))
        )
          continue;
        const canvas = raster(bitmap, edge),
          data = await jpg(canvas, q);
        if (data.length >= doc.context.lookup(ref).contents.length) continue;
        const dict = d.clone();
        // Browser canvas JPEG encoders emit three-channel data even for gray scans.
        dict.set(key("ColorSpace"), key("DeviceRGB"));
        dict.set(key("Width"), PDFNumber.of(canvas.width));
        dict.set(key("Height"), PDFNumber.of(canvas.height));
        doc.context.assign(ref, PDFRawStream.of(dict, data));
      } finally {
        bitmap?.close();
      }
    }
    bytes = await doc.save();
    if (bytes.length <= cap) return bytes;
  }
  throw "pdfFail";
}
async function photoPdf(job, cap, book) {
  const images = [],
    gray = $("gray").checked,
    card = book && $("paper").value === "card",
    a4 = book && $("paper").value === "A4";
  const edge = Math.min(2600, Math.floor(Math.sqrt(18000000 / pages.length)));
  for (const [i, p] of pages.entries()) {
    if (job !== id) throw "cancel";
    status("working", i + 1 + " / " + pages.length);
    if (book) {
      const bitmap = await createImageBitmap(p.file);
      const canvas = raster(bitmap, edge, p.angle, gray);
      bitmap.close();
      images.push({ canvas, w: canvas.width * 0.75, h: canvas.height * 0.75 });
    } else {
      const page = await renderPage(sourceDoc, i, edge);
      if (gray) page.canvas = raster(page.canvas, edge, 0, true);
      images.push(page);
    }
  }
  async function build(side, q) {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const sheet = card ? doc.addPage([595.28, 841.89]) : null;
    let index = 0;
    for (const { canvas, w, h } of images) {
      if (job !== id) throw "cancel";
      const data = await jpg(
        side >= Math.max(canvas.width, canvas.height)
          ? canvas
          : raster(canvas, side),
        q,
      );
      const image = await doc.embedJpg(data);
      const page = sheet || doc.addPage(a4 ? [595.28, 841.89] : [w, h]);
      const size = image.scaleToFit(
        card ? 360 : page.getWidth(),
        card ? 280 : page.getHeight(),
      );
      page.drawImage(image, {
        ...size,
        x: (page.getWidth() - size.width) / 2,
        y: card
          ? (index++ ? 260 : 580) - size.height / 2
          : (page.getHeight() - size.height) / 2,
      });
    }
    return doc.save();
  }
  for (let side = edge; ; side = Math.max(480, Math.floor(side * 0.75))) {
    let best = await build(side, 0.45);
    if (best.length <= cap) {
      let lo = 46,
        hi = 95;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1,
          b = await build(side, mid / 100);
        if (b.length <= cap) {
          best = b;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      return best;
    }
    if (side === 480) throw "fail";
  }
}
async function makePdf() {
  if (!input) return status("pdfMissing");
  const card = mode === "book" && $("paper").value === "card";
  if (card && pages.length !== 2) return status("card");
  if (
    checking &&
    (!$("pageLimit").validity.valid ||
      (+$("pageLimit").value && pages.length > +$("pageLimit").value))
  )
    return status("rules");
  const job = ++id,
    cap = limit(),
    book = mode === "book",
    flat = book || $("flatten").checked;
  busy = true;
  status("working");
  try {
    const original = !flat && file.size <= cap;
    const blob = original
      ? file
      : new Blob(
          [await (flat ? photoPdf(job, cap, book) : structural(job, cap))],
          { type: "application/pdf" },
        );
    if (job !== id) return;
    if (blob.size > cap) throw "fail";
    const doc = await openPdf(new Uint8Array(await blob.arrayBuffer()));
    const thumbs = [];
    try {
      if (doc.numPages !== (card ? 1 : input.count)) throw "pdfBad";
      for (let i = 0; i < doc.numPages; i++) {
        const { canvas } = await renderPage(doc, i, 650);
        if (job !== id) return;
        const img = new Image();
        img.alt = String(i + 1);
        img.src = canvas.toDataURL("image/jpeg");
        thumbs.push(img);
      }
    } finally {
      doc.destroy();
    }
    const name =
      checking && $("ascii").checked
        ? "upload.pdf"
        : file.name.replace(/\.pdf$/i, "") + "-fit.pdf";
    const meta = { blob, count: thumbs.length };
    if (checking && !audit(meta, name, blob.size, true).ok) throw "rules";
    output = meta;
    $("save").href = URL.createObjectURL(blob);
    $("save").download = name;
    pdfOutput.replaceChildren(...thumbs);
    $("result").hidden = false;
    busy = false;
    status(original ? "pdfSame" : "pdfReady");
    render();
    $("status").scrollIntoView();
  } catch (e) {
    if (job === id) {
      busy = false;
      clearResult();
      status(e === "fail" ? "bookFail" : messages[e] ? e : "pdfBad");
    }
  }
}
