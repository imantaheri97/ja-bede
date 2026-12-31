const messages = {
  batchCap:
    "در هر گروه حداکثر ۲۰ عکس با مجموع حجم ۳۰ مگابایت انتخاب کن.|Choose up to 20 photos totalling at most 30 MB.",
  batchReady: "✓ آمادهٔ دانلود|✓ Ready for download",
  batchFailed:
    "هیچ عکسی آماده نشد. پیام هر فایل را بررسی کن.|No photos ready. Check the message for each file.",
  zipFailed:
    "ساخت ZIP ممکن نشد. عکس‌ها را جداگانه دانلود کن.|Could not create ZIP. Download photos individually.",
  packing: "در حال ساخت فایل ZIP…|Creating ZIP…",
  stopped:
    "پردازش متوقف شد. می‌توانی دوباره شروع کنی.|Processing stopped. You can start again.",
  card: "برای پشت و روی کارت دقیقاً دو عکس انتخاب کن.|Choose exactly two photos for the front and back.",
  bookFail:
    "سقف را افزایش بده یا تعداد صفحات را کم کن.|Raise the limit or reduce the page count.",
  zoom: "این کادر نیاز به بزرگ کردن عکس دارد. بزرگ‌نمایی یا ابعاد را کم کن یا حاشیه بگذار.|This crop would upscale the image. Reduce zoom or dimensions, or use padding.",
  dimensions:
    "ابعاد معتبر وارد کن. حداکثر ۸۱۹۲ پیکسل و ۱۶ مگاپیکسل.|Enter valid dimensions up to 8192 px and 16 MP.",
  rules:
    "همهٔ شرایط برقرار نشد. تعداد صفحات، ابعاد یا فرمت را تغییر بده.|Rules not met. Check page count, size or format.",
  pdfBad:
    "PDF خوانده نشد. فایل سالم، بدون رمز، بدون امضا و بدون فرم انتخاب کن.|Choose a readable PDF without encryption, signatures or forms.",
  cap: "حداکثر ۳۰ مگابایت، ۳۰ صفحه یا ۱۲ عکس. تصاویر کوچک‌تر انتخاب کن.|Limit of 30 MB, 30 pages or 12 photos. Try smaller files.",
  pdfFail:
    "سقف را افزایش بده یا در صورت پذیرش حذف متن و لینک‌ها، تبدیل صفحات به عکس را انتخاب کن.|Raise the cap or allow rasterization if losing text and links is acceptable.",
  pdfReady: "✓ فایل PDF آمادهٔ دانلود است|✓ PDF ready for download",
  pdfMissing: "ابتدا فایل انتخاب کن.|Choose a file first.",
  pdfSame: "PDF اصلی در محدودهٔ مجاز است.|Original PDF already fits.",

  type: "فقط عکس ثابت JPEG، PNG یا WebP انتخاب کن.|Choose a static JPEG, PNG or WebP image.",
  animated:
    "تصویر متحرک پذیرفته نمی‌شود. یک عکس ثابت انتخاب کن.|Animated images are unsupported. Choose a still image.",
  bad: "عکس خراب است یا مرورگر نتوانست آن را پردازش کند.|Damaged image or browser processing error.",
  large:
    "حد ورودی ۳۰ مگابایت، ۱۶ مگاپیکسل و ۸۱۹۲ پیکسل برای هر ضلع است.|Maximum input is 30 MB, 16 megapixels and 8192 pixels per side.",
  unsupported:
    "مرورگر یا فرمت خروجی پشتیبانی نمی‌شود. مرورگر به‌روز یا فرمت دیگری را امتحان کن.|Unsupported browser or encoder. Try a current browser or another format.",
  fail: "با این سقف خروجی مناسبی پیدا نشد. سقف را بیشتر کن، ضلع کوچک‌تری بده یا فرمت را تغییر بده.|No suitable result. Raise the limit, set a smaller long edge or change format.",
  missing: "اول یک عکس انتخاب کن.|Choose a photo first.",
  size: "سقف حجم باید عدد مثبت و معادل تعداد صحیح بایت باشد.|Enter a positive size in whole bytes after conversion.",
  edge: "ضلع باید عدد صحیح مثبت باشد.|Enter a positive whole number of pixels.",
  reading: "در حال خواندن عکس…|Reading photo…",
  working: "در حال آماده‌سازی…|Preparing…",
  ready: "✓ عکس آمادهٔ دانلود است|✓ Photo ready to download",
  original: "عکس اصلی آمادهٔ آپلود است|Original photo is ready to upload",
  one: "فقط یک عکس انتخاب کن.|Choose one photo at a time.",
};
let lang = document.documentElement.lang === "en" ? 1 : 0,
  file,
  input,
  output,
  worker,
  id = 0,
  busy = false,
  state = "",
  progress = "";
const translate = (s) => s.split("|")[lang];
const num = (n) => n.toLocaleString(lang ? "en" : "fa");
const describe = (meta, blob) =>
  meta.width +
  " × " +
  meta.height +
  " · " +
  meta.format +
  " · " +
  blob.size.toLocaleString("en") +
  " B";
function status(key = "", value = "") {
  state = key;
  progress = value;
  $("status").className = [
    "",
    "ready",
    "batchReady",
    "packing",
    "stopped",
    "pdfReady",
    "pdfSame",
    "original",
    "reading",
    "working",
  ].includes(key)
    ? ""
    : "error";
  $("status").textContent = key ? translate(messages[key]) + " " + value : "";
  if (key === "batchReady") {
    const count = batch.filter((item) => item.result).length;
    const failed = batch.length - count;
    $("status").textContent +=
      " · " + num(count) + translate(" از | of ") + num(batch.length);
    if (failed)
      $("status").textContent +=
        " · " +
        num(failed) +
        translate(" مورد ناموفق، فهرست را بررسی کن.| failed. Check the list.");
  }
  $("go").disabled = busy || state === "reading";
}
function render() {
  document.title = lang ? "Fit to Upload" : "جا بده | Fit to Upload";
  document.querySelector(".brand").classList.toggle("english", !!lang);
  document.documentElement.lang = lang ? "en" : "fa";
  document.documentElement.dir = lang ? "ltr" : "rtl";
  for (const e of document.querySelectorAll("[data-t]"))
    e.textContent = translate(e.dataset.t);
  for (const [i, e] of document.querySelectorAll("i").entries())
    e.textContent = num(i + 1);
  $("fa").setAttribute("aria-pressed", !lang);
  $("en").setAttribute("aria-pressed", !!lang);
  $("pickText").textContent = translate(
    input ? "تغییر عکس|Change photo" : "انتخاب فایل|Select file",
  );
  $("bgLabel").hidden = !(input?.alpha && $("format").value === "JPEG");
  $("source").style.background = $("bgLabel").hidden ? "" : $("bg").value;
  if (output) {
    const reduction = 100 * (1 - output.blob.size / file.size);
    $("delta").textContent =
      num(+Math.abs(reduction).toFixed(2)) +
      "% " +
      translate(reduction >= 0 ? "کاهش حجم|smaller" : "افزایش حجم|larger");
  }
  studio();
  renderBatch();
  status(state, progress);
}
function limit() {
  const digits = $("size")
    .value.trim()
    .replace(/[۰-۹٠-٩]/g, (c) => c.charCodeAt(0) % 16)
    .replace("٫", ".");
  if (!/^\d*\.?\d+$/.test(digits)) return 0;
  const [whole, frac = ""] = digits.split("."),
    places = $("unit").value === "KB" ? 3 : 6;
  if (/[1-9]/.test(frac.slice(places))) return 0;
  const bytes = Number(whole + frac.slice(0, places).padEnd(places, "0"));
  return Number.isSafeInteger(bytes) ? bytes : 0;
}
function clearResult() {
  pdfOutput.replaceChildren();
  if (output) URL.revokeObjectURL($("save").href);
  output = null;
  $("save").removeAttribute("href");
  $("after").removeAttribute("src");
  $("result").hidden = true;
}
function change() {
  clearResult();
  if (batch.length && state !== "reading") invalidateBatch();
  if (busy) {
    if (pdfMode) {
      id++;
      busy = false;
    } else load(file);
  }
  if (state !== "reading") status();
  for (const [i, b] of [...$("presets").children].entries())
    b.setAttribute(
      "aria-pressed",
      limit() === [100000, 200000, 500000, 1000000][i],
    );
  render();
}
// Some browsers decode images on the page but lack a 2D canvas in workers.
function pageEncoder() {
  const channel = new MessageChannel();
  const encoder = channel.port1,
    client = channel.port2;
  imageEngine(false, encoder);
  client.terminate = () => {
    encoder.closed = true;
    encoder.close();
    client.close();
  };
  return client;
}
function clearPhoto() {
  worker?.terminate();
  worker = null;
  busy = false;
  id++;
  clearResult();
  URL.revokeObjectURL($("source").src);
  for (const key of ["source", "before"]) $(key).removeAttribute("src");
  input = null;
  file = null;
  $("loaded").hidden = true;
  $("empty").hidden = false;
}
function photoWorker(local) {
  if (local) return pageEncoder();
  const url = URL.createObjectURL(
    new Blob(
      [
        grayscale.toString(),
        "\n",
        drawFrame.toString(),
        "\n;(" + imageEngine.toString() + ")()",
      ],
      {
        type: "text/javascript",
      },
    ),
  );
  try {
    return new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}
function load(f, local = false) {
  clearPhoto();
  file = f;
  status("reading");
  render();
  if (!f) return status("one");
  try {
    worker = photoWorker(local);
  } catch {
    return local ? status("unsupported") : load(f, true);
  }
  const sourceWorker = worker;
  worker.onerror = () => {
    if (worker !== sourceWorker) return;
    if (!local && !input) return load(f, true);
    busy = false;
    status("unsupported");
  };
  worker.onmessage = ({ data }) => {
    if (data.id !== id) return;
    if (data.progress) return status("working", data.progress + " px");
    busy = false;
    if (data.error === "unsupported" && !local && !input) return load(f, true);
    if (data.error) return status(data.error);
    if (data.input) {
      input = data.input;
      $("loaded").hidden = false;
      $("empty").hidden = true;
      $("source").src = $("before").src = URL.createObjectURL(file);
      $("name").textContent = file.name;
      $("info").textContent = $("before").nextElementSibling.textContent =
        describe(input, file);
      if (input.alpha && $("format").value === "JPEG")
        document.querySelector("details").open = true;
      status();
    } else {
      if (data.output.blob.size > limit()) return status("fail");
      output = data.output;
      $("after").src = $("save").href = URL.createObjectURL(output.blob);
      $("save").download =
        (checking && $("ascii").checked ? "upload" : file.name).replace(
          /\.[^.]+$/,
          "",
        ) +
        "-fit." +
        { JPEG: "jpg", PNG: "png", WebP: "webp" }[output.format];
      $("after").nextElementSibling.textContent = describe(output, output.blob);
      if (
        checking &&
        !audit(output, $("save").download, output.blob.size, true).ok
      ) {
        clearResult();
        return status("rules");
      }
      $("result").hidden = false;
      status(output.original ? "original" : "ready");
      $("status").scrollIntoView({ block: "start" });
    }
    render();
  };
  worker.postMessage({ file, id });
}
$("pick").onclick = () => $("file").click();
$("file").onchange = (e) => {
  if (e.target.files.length) receive([...e.target.files]);
  e.target.value = "";
};
document.ondragover = (e) => {
  e.preventDefault();
  $("drop").classList.add("over");
};
document.ondragleave = () => $("drop").classList.remove("over");
document.ondrop = (e) => {
  e.preventDefault();
  document.ondragleave();
  const files = e.dataTransfer.files;
  if (canBatch() && input && files.length) return addBatch([file, ...files]);
  receive([...files]);
};
$("fa").onclick = () => {
  lang = 0;
  render();
};
$("en").onclick = () => {
  lang = 1;
  render();
};
for (const b of $("presets").children)
  b.onclick = () => {
    const [size, unit] = b.textContent.split(" ");
    $("unit").value = unit;
    $("size").value = size;
    change();
  };
for (const key of ["size", "unit", "format", "bg", "strip", "edge"])
  $(key).oninput = change;
function photoSettings(meta) {
  let frame;
  if (custom()) {
    frame = options(meta);
    const rot = frame.angle % 180;
    if (
      frame.crop &&
      Math.max(
        frame.width / (rot ? meta.height : meta.width),
        frame.height / (rot ? meta.width : meta.height),
      ) *
        frame.zoom >
        1
    )
      throw "zoom";
  }
  return {
    limit: limit(),
    frame,
    edge: $("edge").valueAsNumber,
    format: $("format").value,
    strip: $("strip").checked,
    bg: $("bg").value,
  };
}
$("go").onclick = () => {
  clearResult();
  if (!limit()) return status("size");
  if (!$("edge").validity.valid) return status("edge");
  if (pdfMode) return makePdf();
  if (batch.length) return runBatch();
  if (!input) return status("missing");
  try {
    const settings = photoSettings(input);
    busy = true;
    status("working");
    worker.postMessage({ id: ++id, ...settings });
  } catch (e) {
    busy = false;
    status(typeof e === "string" ? e : "bad");
  }
};

function receive(files) {
  if (!files.length) return;
  if (pdfMode) readPages(files);
  else if (canBatch() && (batch.length || files.length > 1)) addBatch(files);
  else load(files.length === 1 ? files[0] : null);
}
for (const b of document.querySelectorAll("#tools button"))
  b.onclick = () => {
    if (mode !== b.dataset.mode) setup(b.dataset.mode);
  };
pickType.onchange = () => setup("check", true);
$("source").onload = track;
for (const el of document.querySelectorAll(
  "#pdfSettings input,#pdfSettings select,#custom input,#custom select,#ascii",
))
  el.oninput = () => {
    if (el.id === "template") applyTemplate();
    change();
  };
setup("photo");
