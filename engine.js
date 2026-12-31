// Serialized into a local worker so the static page also works from disk.
function imageEngine(validateOnly = false, port = self) {
  const postMessage = (data) => port.postMessage(data);
  function canvasFor(w, h) {
    if (port === self) return new OffscreenCanvas(w, h);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.convertToBlob = ({ type, quality }) =>
      new Promise((resolve, reject) =>
        c.toBlob(
          (blob) => (blob ? resolve(blob) : reject("unsupported")),
          type,
          quality,
        ),
      );
    return c;
  }
  let file, bitmap, alpha, kind;
  async function thumbnail(image) {
    const scale = Math.min(1, 360 / Math.max(image.width, image.height));
    const c = canvasFor(
      Math.max(1, Math.round(image.width * scale)),
      Math.max(1, Math.round(image.height * scale)),
    );
    c.getContext("2d").drawImage(image, 0, 0, c.width, c.height);
    return c.convertToBlob({ type: "image/png" });
  }
  function check(w, h) {
    if (!w || !h) throw "bad";
    if (w * h > 16000000 || Math.max(w, h) > 8192) throw "large";
  }
  function inspect(buffer) {
    const d = new DataView(buffer),
      n = d.byteLength;
    const u = (i) => d.getUint32(i),
      le = (i) => d.getUint32(i, true),
      byte = (i) => d.getUint8(i);
    const tag = (i) => String.fromCharCode(...new Uint8Array(buffer, i, 4));
    if (n < 4) throw "type";
    if (u(0) === 0x89504e47) {
      if (u(4) !== 0x0d0a1a0a || tag(12) !== "IHDR") throw "bad";
      check(u(16), u(20));
      for (let i = 8; i + 12 <= n; i += 12 + u(i)) {
        if (i + 12 + u(i) > n) throw "bad";
        const t = tag(i + 4);
        if (["acTL", "fcTL", "fdAT"].includes(t)) throw "animated";
        if (t === "IEND" && u(i) === 0) return "PNG";
      }
      throw "bad";
    }
    if (tag(0) === "RIFF" && tag(8) === "WEBP") {
      if (le(4) + 8 !== n) throw "bad";
      let frames = 0;
      for (let i = 12; i + 8 <= n; i += 8 + le(i + 4) + (le(i + 4) % 2)) {
        const t = tag(i),
          p = i + 8;
        if (p + le(i + 4) > n) throw "bad";
        if (t === "ANIM" || t === "ANMF" || (t === "VP8X" && byte(p) & 2))
          throw "animated";
        if (t === "VP8X")
          check(1 + (le(p + 4) & 0xffffff), 1 + (le(p + 7) & 0xffffff));
        if (t === "VP8 ") {
          check(
            d.getUint16(p + 6, true) & 16383,
            d.getUint16(p + 8, true) & 16383,
          );
          frames++;
        }
        if (t === "VP8L") {
          check(1 + (le(p + 1) & 16383), 1 + ((le(p + 1) >>> 14) & 16383));
          frames++;
        }
      }
      if (frames !== 1) throw "bad";
      return "WebP";
    }
    if (d.getUint16(0) === 0xffd8) {
      let end = n - 2;
      while (end > 0 && d.getUint16(end) !== 0xffd9) end--;
      if (!end) throw "bad";
      let found = false;
      for (let i = 2; i < end;) {
        if (byte(i++) !== 255) throw "bad";
        while (byte(i) === 255) i++;
        const marker = byte(i++),
          length = d.getUint16(i);
        if (length < 2 || i + length > end) throw "bad";
        if ([192, 193, 194].includes(marker)) {
          check(d.getUint16(i + 5), d.getUint16(i + 3));
          found = true;
        }
        if (marker === 218 && found) return "JPEG";
        i += length;
      }
      throw "bad";
    }
    throw "type";
  }
  function hasAlpha() {
    if (kind === "JPEG") return false;
    const c = canvasFor(bitmap.width, 128).getContext("2d", {
      willReadFrequently: true,
    });
    for (let y = 0; y < bitmap.height; y += 128) {
      const h = Math.min(128, bitmap.height - y);
      c.clearRect(0, 0, bitmap.width, h);
      c.drawImage(bitmap, 0, -y);
      const { data } = c.getImageData(0, 0, bitmap.width, h);
      for (let k = 3; k < data.length; k += 4) if (data[k] < 255) return true;
    }
    return false;
  }
  async function fit({ limit, format, edge, strip, bg, id, frame }) {
    const { width: w, height: h } = frame || bitmap,
      long = Math.max(w, h);
    let side = Math.min(long, edge || long);
    const unchanged =
      !frame ||
      (frame.angle === 0 &&
        !frame.mask &&
        !frame.stamp &&
        !frame.mono &&
        (!frame.opaque || !alpha) &&
        (!frame.crop || frame.zoom === 1) &&
        w === bitmap.width &&
        h === bitmap.height);
    if (unchanged && !format && !strip && side === long && file.size <= limit)
      return {
        blob: file,
        width: w,
        height: h,
        format: kind,
        original: true,
        alpha,
      };
    // Prefer lossless encoding for artwork whenever the full PNG fits.
    const types = format
      ? [format]
      : alpha
        ? ["PNG", "WebP"]
        : ["JPEG", "WebP"];
    const floor = frame?.exact ? side : Math.min(side, 320);
    const canvas = canvasFor(1, 1),
      ctx = canvas.getContext("2d", { willReadFrequently: !!frame?.mono });
    while (true) {
      const width = (canvas.width = Math.max(1, Math.round((w * side) / long)));
      const height = (canvas.height = Math.max(
        1,
        Math.round((h * side) / long),
      ));
      postMessage({ id, progress: side });
      ctx.imageSmoothingQuality = "high";
      if (alpha && format === "JPEG") {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);
      }
      if (frame) drawFrame(ctx, bitmap, width, height, frame);
      else ctx.drawImage(bitmap, 0, 0, width, height);
      let smallest = Infinity;
      for (const type of types) {
        const mime = "image/" + type.toLowerCase();
        async function encode(q) {
          if (port.closed) throw "cancel";
          const blob = await canvas.convertToBlob({
            type: mime,
            quality: q / 100,
          });
          if (blob.type !== mime || !blob.size) return null;
          smallest = Math.min(smallest, blob.size);
          return blob.size <= limit ? blob : null;
        }
        let best = await encode(45);
        if (!best) continue;
        if (type !== "PNG") {
          let lo = 46,
            hi = 97;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1,
              b = await encode(mid);
            if (b) {
              best = b;
              lo = mid + 1;
            } else hi = mid - 1;
          }
        }
        return { blob: best, width, height, format: type };
      }
      if (!isFinite(smallest)) throw "unsupported";
      if (side === floor) throw "fail";
      side = Math.max(
        floor,
        Math.floor(
          side * Math.max(0.65, Math.min(0.92, Math.sqrt(limit / smallest))),
        ),
      );
    }
  }
  if (validateOnly) return inspect;
  port.onmessage = async ({ data }) => {
    const { id } = data;
    try {
      if (
        (port === self &&
          (typeof OffscreenCanvas === "undefined" ||
            !OffscreenCanvas.prototype.convertToBlob ||
            !new OffscreenCanvas(1, 1).getContext("2d"))) ||
        typeof createImageBitmap === "undefined"
      )
        throw "unsupported";
      if (data.file) {
        file = data.file;
        if (file.size > 30000000) throw "large";
        kind = inspect(await file.arrayBuffer());
        bitmap = await createImageBitmap(file, {
          imageOrientation: "from-image",
        });
        check(bitmap.width, bitmap.height);
        alpha = hasAlpha();
        postMessage({
          id,
          thumb: data.preview ? await thumbnail(bitmap) : null,
          input: {
            width: bitmap.width,
            height: bitmap.height,
            format: kind,
            alpha,
          },
        });
      } else {
        const output = await fit(data);
        if (data.frame || data.preview) {
          const old = bitmap,
            oldKind = kind;
          bitmap = await createImageBitmap(output.blob);
          kind = inspect(await output.blob.arrayBuffer());
          output.alpha = hasAlpha();
          output.width = bitmap.width;
          output.height = bitmap.height;
          output.format = kind;
          if (data.preview) output.thumb = await thumbnail(bitmap);
          bitmap.close();
          bitmap = old;
          kind = oldKind;
        }
        if (output.blob.size > data.limit) throw "fail";
        postMessage({ id, output });
      }
    } catch (e) {
      postMessage({ id, error: typeof e === "string" ? e : "bad" });
    }
  };
}
