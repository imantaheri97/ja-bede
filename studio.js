const $ = (id) => document.getElementById(id);
let mode = "photo",
  pdfMode = false,
  checking = false;
const hints = {
  photo:
    "تا ۲۰ عکس، در مجموع ۳۰ مگابایت. سقف حجم برای هر عکس جداگانه است.|Choose up to 20 photos, 30 MB total. The size limit applies to each photo.",
  doc: "یک قالب انتخاب کن و کادر نهایی را ببین. برای مدرک چندصفحه‌ای از «عکس به PDF» استفاده کن.|Choose a preset and review the framing. Use Photos to PDF for multi-page documents.",
  check:
    "شرایط سایت مقصد را وارد کن. نتیجهٔ بررسی قبل و بعد از اصلاح نمایش داده می‌شود.|Enter the upload rules to check the file before and after conversion.",
  pdf: "یک PDF تا ۳۰ مگابایت و ۳۰ صفحه. ابتدا فشرده‌سازی با حفظ متن را امتحان کن.|One PDF up to 30 MB and 30 pages. Try text-preserving compression first.",
  book: "تا ۱۲ عکس، مجموعاً ۳۰ مگابایت. ترتیب را مشخص کن. شفافیت با سفید جایگزین می‌شود.|Up to 12 photos, 30 MB total. Arrange pages below. Transparency is replaced with white.",
};
const custom = () => mode === "doc" || (checking && !pdfMode);
const preview = document.createElement("canvas");
preview.id = "preview";
$("info").after(preview);
const pdfOutput = document.createElement("div");
pdfOutput.id = "pdfOutput";
$("delta").before(pdfOutput);
const pickType = document.createElement("select");
pickType.id = "checkType";
pickType.innerHTML =
  '<option value="image" data-t="عکس|Photo"></option><option>PDF</option>';
$("drop").before(pickType);
function setup(next, keep = false) {
  resetBatch();
  mode = next;
  checking = mode === "check";
  if (!keep) pickType.value = "image";
  pdfMode =
    ["pdf", "book"].includes(mode) || (checking && pickType.value === "PDF");
  worker?.terminate();
  id++;
  busy = false;
  clearResult();
  resetPages();
  if (file) URL.revokeObjectURL($("source").src);
  input = output = file = null;
  $("source").removeAttribute("src");
  $("before").removeAttribute("src");
  $("loaded").hidden = true;
  $("empty").hidden = false;
  for (const b of document.querySelectorAll("#tools button"))
    b.setAttribute("aria-pressed", b.dataset.mode === mode);
  pickType.hidden = !checking;
  $("file").multiple = mode === "book" || canBatch();
  $("file").accept =
    pdfMode && mode !== "book"
      ? "application/pdf"
      : "image/jpeg,image/png,image/webp";
  $("pdfSettings").hidden = !pdfMode;
  $("custom").hidden = !custom();
  $("templateLabel").hidden = $("marks").hidden = mode !== "doc";
  $("asciiLabel").hidden = !checking;
  $("paperLabel").hidden = mode !== "book";
  $("flattenLabel").hidden = mode === "book";
  $("pageLimitLabel").hidden = !checking;
  $("strip").parentElement.hidden = pdfMode;
  document.querySelector("details").hidden = pdfMode;
  document.querySelector("details").open = custom();
  $("edge").parentElement.hidden = custom();
  for (const k of ["edge", "stamp", "wide", "tall", "pageLimit"])
    $(k).value = "";
  for (const k of [
    "flatten",
    "mask",
    "mono",
    "gray",
    "strip",
    "ascii",
    "opaque",
  ])
    $(k).checked = false;
  $("format").value = "";
  $("fit").value = "pad";
  $("template").selectedIndex = 0;
  $("bg").value = "#ffffff";
  $("zoom").value = 100;
  $("cx").value = $("cy").value = 50;
  $("angle").value = 0;
  $("size").value = pdfMode ? 500 : 200;
  $("unit").value = "KB";
  if (mode === "doc") {
    applyTemplate();
    $("strip").checked = true;
  }
  status();
  change();
}
function applyTemplate() {
  const [w, h] = $("template").value.split(",");
  $("wide").value = +w || "";
  $("tall").value = +h || "";
  $("format").value = "JPEG";
}
function options(meta = input) {
  let w = meta.width,
    h = meta.height;
  const angle = +$("angle").value;
  if (angle % 180) [w, h] = [h, w];
  const a = +$("wide").value,
    b = +$("tall").value;
  const width = a || Math.max(1, Math.round(w * (b ? b / h : 1))),
    height = b || Math.max(1, Math.round(h * (a ? a / w : 1)));
  if (
    !["wide", "tall"].every((k) => $(k).validity.valid) ||
    width * height > 16000000 ||
    Math.max(width, height) > 8192
  )
    throw "dimensions";
  return {
    width,
    height,
    exact: !!(a || b),
    angle,
    crop: $("fit").value === "crop",
    x: +$("cx").value / 100,
    y: +$("cy").value / 100,
    zoom: +$("zoom").value / 100,
    mono: $("mono").checked,
    stamp: $("stamp").value,
    mask: $("mask").checked
      ? ["mx", "my", "mw", "mh"].map((k) => +$(k).value / 100)
      : null,
    opaque: $("opaque").checked || $("format").value === "JPEG",
    color: $("bg").value,
  };
}
// Shared pixel geometry for the live preview and full-size worker render.
function grayscale(ctx, w, h) {
  // Bounded strips avoid allocating a second full image on mobile.
  for (let y = 0; y < h; y += 128) {
    const pixels = ctx.getImageData(0, y, w, Math.min(h - y, 128));
    const d = pixels.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = Math.round(
        0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2],
      );
      d[i] = d[i + 1] = d[i + 2] = gray;
    }
    ctx.putImageData(pixels, 0, y);
  }
}
function drawFrame(ctx, image, w, h, o) {
  ctx.save();
  const rot = o.angle % 180,
    sw = rot ? image.height : image.width,
    sh = rot ? image.width : image.height;
  const scale = o.crop
    ? Math.max(w / sw, h / sh) * o.zoom
    : Math.min(w / sw, h / sh, Math.min(w / o.width, h / o.height));
  if (
    o.opaque ||
    (!o.crop && (sw * scale < w - 0.01 || sh * scale < h - 0.01))
  ) {
    ctx.fillStyle = o.color;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.save();
  ctx.translate(
    (w - sw * scale) * (o.crop ? o.x : 0.5) + (sw * scale) / 2,
    (h - sh * scale) * (o.crop ? o.y : 0.5) + (sh * scale) / 2,
  );
  ctx.rotate((o.angle * Math.PI) / 180);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    image,
    (-image.width * scale) / 2,
    (-image.height * scale) / 2,
    image.width * scale,
    image.height * scale,
  );
  ctx.restore();
  if (o.mono) grayscale(ctx, w, h);
  if (o.mask) {
    const [x, y, a, b] = o.mask;
    ctx.fillStyle = "#000";
    ctx.fillRect(
      Math.floor(w * x),
      Math.floor(h * y),
      Math.ceil(w * a) + 1,
      Math.ceil(h * b) + 1,
    );
  }
  if (o.stamp) {
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-0.38);
    ctx.font = "bold " + Math.max(1, w * 0.07) + "px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(35,45,65,.65)";
    ctx.strokeStyle = "rgba(255,255,255,.75)";
    ctx.lineWidth = w * 0.004;
    ctx.strokeText(o.stamp, 0, 0, w * 0.88);
    ctx.fillText(o.stamp, 0, 0, w * 0.88);
  }
  ctx.restore();
}
function track() {
  preview.hidden = !custom() || !input;
  $("source").classList.toggle("compact", custom());
  if (preview.hidden || !$("source").naturalWidth) return;
  try {
    const o = options(),
      s = Math.min(1, 760 / Math.max(o.width, o.height));
    preview.width = Math.max(1, Math.round(s * o.width));
    preview.height = Math.max(1, Math.round(s * o.height));
    drawFrame(
      preview.getContext("2d", { willReadFrequently: true }),
      $("source"),
      preview.width,
      preview.height,
      o,
    );
  } catch {
    preview.width = 1;
  }
}
function audit(meta, name, size, after = false) {
  const rows = [];
  const row = (label, value, ok) =>
    rows.push([ok, (ok ? "✓ " : "✕ ") + translate(label) + "  " + value]);
  row("حجم به بایت|Size in bytes", size + " / " + limit(), size <= limit());
  if (pdfMode) {
    const max = +$("pageLimit").value;
    row("فرمت|Format", "PDF", true);
    row(
      "صفحات|Pages",
      meta.count + (max ? " / " + max : ""),
      !max || meta.count <= max,
    );
  } else {
    const format = $("format").value;
    row(
      "فرمت|Format",
      meta.format + (format ? " → " + format : ""),
      !format || meta.format === format,
    );
    for (const [key, label, actual] of [
      ["wide", "عرض|Width", meta.width],
      ["tall", "ارتفاع|Height", meta.height],
    ]) {
      const target = +$(key).value;
      row(
        label,
        actual + (target ? " → " + target : ""),
        !target || target === actual,
      );
    }
    row(
      "شفافیت|Transparency",
      meta.alpha ? translate("دارد|Yes") : translate("ندارد|No"),
      !meta.alpha || !options().opaque,
    );
  }
  row(
    "نام فایل|Filename",
    name,
    !$("ascii").checked || /^[a-z0-9_.-]+$/i.test(name),
  );
  return {
    ok: rows.every((r) => r[0]),
    text:
      translate(after ? "بعد از اصلاح|After" : "قبل از اصلاح|Before") +
      "\n" +
      rows.map((r) => r[1]).join("\n"),
  };
}
function report() {
  $("audit").textContent = "";
  if (!checking || !input) return;
  try {
    $("audit").textContent = audit(input, file.name, file.size).text;
    if (output)
      $("audit").textContent +=
        "\n\n" + audit(output, $("save").download, output.blob.size, true).text;
  } catch {
    $("audit").textContent = translate(messages.dimensions);
  }
}
function studio() {
  for (const button of document.querySelectorAll("[data-t-title]")) {
    button.title = translate(button.dataset.tTitle);
    button.setAttribute("aria-label", button.title);
  }
  if (checking && output) $("delta").before($("audit"));
  else document.querySelector("details").before($("audit"));
  $("hint").textContent = translate(hints[mode]);
  $("drop").classList.toggle("has-file", !!input);
  $("crop").hidden = $("fit").value !== "crop";
  $("box").hidden = !$("mask").checked;
  $("grayLabel").hidden = mode !== "book" && !$("flatten").checked;
  $("bgLabel").hidden =
    !custom() && !(input?.alpha && $("format").value === "JPEG");
  $("bgLabel").firstElementChild.textContent = translate(
    "رنگ حاشیه یا پس‌زمینهٔ جایگزین|Padding or replacement background",
  );
  const pdf = pdfMode && mode !== "book";
  document.querySelector("h2 span").textContent = translate(
    pdf
      ? "انتخاب PDF|Choose PDF"
      : mode === "book"
        ? "ترتیب عکس‌ها|Photo order"
        : "انتخاب عکس|Choose photo",
  );
  $("empty").querySelector("strong").textContent = translate(
    pdf
      ? "PDF را اینجا رها کن|Drop a PDF here"
      : mode === "book"
        ? "عکس‌ها را اینجا رها کن|Drop photos here"
        : "عکس را اینجا رها کن|Drop a photo here",
  );
  $("empty").querySelector("small").textContent = pdf
    ? "PDF"
    : "JPEG · PNG · WebP";
  $("pickText").textContent = translate(
    mode === "book"
      ? "افزودن عکس|Add photos"
      : input
        ? "تغییر فایل|Replace file"
        : "انتخاب فایل|Select file",
  );
  $("go").querySelector("span").textContent = translate(
    checking
      ? "اصلاح و بررسی دوباره|Fix and recheck"
      : pdfMode
        ? "آماده‌سازی PDF|Prepare PDF"
        : "آماده‌سازی عکس|Prepare photo",
  );
  $("save").textContent = translate(
    pdfMode ? "دانلود PDF|Download PDF" : "دانلود عکس|Download photo",
  );
  document.querySelector(".pair").hidden = pdfMode;
  if (pdfMode && output) $("delta").textContent = pdfStats();
  track();
  report();
}
