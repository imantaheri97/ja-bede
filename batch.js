// A group keeps only the source files, small previews and completed downloads.
// Decode one full image at a time, including on the main-thread fallback.
const batch = [];
const canBatch = () => mode === "photo" || mode === "doc";
let batchJob, currentItem;
$("append").onclick = () => $("moreFiles").click();
$("moreFiles").onchange = (e) => {
  if (file && e.target.files.length) addBatch([file, ...e.target.files]);
  e.target.value = "";
};
$("clearBatch").onclick = () => {
  resetBatch();
  status();
  render();
};
$("cancelBatch").onclick = () => {
  invalidateBatch();
  status("stopped");
  render();
};
function invalidateBatch() {
  batchJob?.abort();
  batchJob = currentItem = null;
  busy = false;
  for (const item of batch) {
    if (item.result) {
      URL.revokeObjectURL(item.result.url);
      URL.revokeObjectURL(item.result.preview);
    }
    item.result = item.failure = null;
  }
  if ($("zip").hasAttribute("href")) URL.revokeObjectURL($("zip").href);
  $("zip").removeAttribute("href");
  $("comparisons").replaceChildren();
  $("batchResult").hidden = true;
}
function resetBatch() {
  invalidateBatch();
  for (const item of batch) if (item.preview) URL.revokeObjectURL(item.preview);
  batch.length = 0;
  $("queue").replaceChildren();
}
function addBatch(files) {
  if (batchJob) return;
  if (
    batch.length + files.length > 20 ||
    [...batch.map((x) => x.file), ...files].reduce((n, f) => n + f.size, 0) >
      30000000
  )
    return status("batchCap");
  clearPhoto();
  batch.push(...files.map((file) => ({ file })));
  runBatch(true);
}
function removeItem(item) {
  invalidateBatch();
  if (item.preview) URL.revokeObjectURL(item.preview);
  batch.splice(batch.indexOf(item), 1);
  status();
  render();
}
function element(parent, tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  parent.append(node);
  return node;
}
function itemMessage(item) {
  if (item === currentItem) return translate(messages[state]);
  if (item.error || item.failure)
    return translate(messages[item.error || item.failure]);
  if (item.result)
    return translate(messages[item.result.original ? "original" : "ready"]);
  return translate("در صف|Queued");
}
function renderBatch() {
  const active = batch.length > 0;
  $("batch").hidden = !active;
  $("append").hidden = !(canBatch() && input);
  $("cancelBatch").hidden = !active || !busy;
  $("pick").disabled = !!batchJob;
  if (!canBatch()) return;
  $("empty").hidden = !!input || active;
  document.querySelector("h2 span").textContent = translate(
    "انتخاب عکس‌ها|Choose photos",
  );
  $("empty").querySelector("strong").textContent = translate(
    "یک یا چند عکس اینجا رها کن|Drop one or more photos here",
  );
  if (mode === "doc")
    $("hint").textContent += translate(
      " تا ۲۰ عکس، در مجموع ۳۰ مگابایت. کادر هر خروجی را بررسی کن.| Up to 20 photos, 30 MB total. Check each resulting frame.",
    );
  if (!active) return;
  $("pickText").textContent = translate("افزودن عکس|Add photos");
  $("go").querySelector("span").textContent = translate(
    "آماده‌سازی گروهی|Prepare all photos",
  );
  document.querySelector("section + section h2 span").textContent = translate(
    "سقف حجم هر عکس|Size limit per photo",
  );
  const background =
    $("format").value === "JPEG" && batch.some((item) => item.meta?.alpha);
  if (background) $("bgLabel").hidden = false;
  $("batchCount").textContent =
    num(batch.length) +
    translate(" فایل| files") +
    " · " +
    num(+(batch.reduce((n, x) => n + x.file.size, 0) / 1e6).toFixed(2)) +
    " MB";
  const list = $("queue");
  const scroll = list.scrollTop;
  list.replaceChildren();
  for (const item of batch) {
    const row = element(list, "div");
    row.className = "queued";
    if (item.preview) {
      const img = element(row, "img");
      img.alt = "";
      img.src = item.preview;
      if (background && item.meta.alpha) img.style.background = $("bg").value;
    }
    const details = element(row, "div");
    element(details, "bdi", item.file.name);
    if (item.meta)
      element(details, "small", describe(item.meta, item.file)).dir = "ltr";
    const note = element(details, "small", itemMessage(item));
    if (item.error || item.failure) note.className = "issue";
    if (item.result) note.className = "done";
    const remove = element(row, "button", "×");
    remove.setAttribute(
      "aria-label",
      translate("حذف |Remove ") + item.file.name,
    );
    remove.disabled = !!batchJob;
    remove.onclick = () => removeItem(item);
  }
  list.scrollTop = scroll;
  const ready = batch.filter((item) => item.result);
  $("batchResult").hidden = !ready.length || busy;
  if ($("batchResult").hidden) return;
  $("zip").hidden = !$("zip").hasAttribute("href");
  $("zip").textContent =
    translate("دانلود عکس‌های آماده با ZIP|Download ready photos as ZIP") +
    " (" +
    num(ready.length) +
    ")";
  $("comparisons").replaceChildren();
  for (const item of ready) {
    const result = item.result;
    const card = element($("comparisons"), "div");
    card.className = "comparison";
    element(card, "bdi", result.name);
    const pair = element(card, "div");
    pair.className = "pair";
    for (const [label, src, meta, blob] of [
      ["قبل|Before", item.preview, item.meta, item.file],
      ["بعد|After", result.preview, result, result.blob],
    ]) {
      const figure = element(pair, "figure");
      element(figure, "b", translate(label));
      const image = element(figure, "img");
      image.alt = translate(label) + " " + item.file.name;
      image.src = src;
      element(figure, "figcaption", describe(meta, blob)).dir = "ltr";
    }
    const reduction = 100 * (1 - result.blob.size / item.file.size);
    element(
      card,
      "small",
      result.original
        ? translate(messages.original)
        : num(+Math.abs(reduction).toFixed(2)) +
            "% " +
            translate(
              reduction >= 0 ? "کاهش حجم|smaller" : "افزایش حجم|larger",
            ),
    );
    const link = element(card, "a", translate("دانلود عکس|Download photo"));
    link.href = result.url;
    link.download = result.name;
    link.setAttribute("aria-label", link.textContent + " " + result.name);
  }
}

// Each worker has a single owner. Aborting closes both worker and fallback ports.
function processItem(item, inspect, signal, local = false) {
  return new Promise((resolve) => {
    let client;
    let finished = false;
    const cleanup = () => {
      finished = true;
      client?.terminate();
      signal.removeEventListener("abort", stop);
    };
    const stop = () => {
      cleanup();
      resolve(null);
    };
    const finish = (data) => {
      if (finished) return;
      cleanup();
      if (data.error === "unsupported" && !local)
        resolve(processItem(item, inspect, signal, true));
      else resolve(data);
    };
    try {
      client = photoWorker(local);
      signal.addEventListener("abort", stop);
      client.onerror = () => finish({ error: "unsupported" });
      client.onmessage = ({ data }) => {
        if (finished || data.progress) return;
        if (data.input && !inspect) {
          try {
            client.postMessage({ ...photoSettings(data.input), preview: true });
          } catch (e) {
            finish({ error: typeof e === "string" ? e : "bad" });
          }
        } else finish(data);
      };
      client.postMessage({ file: item.file, preview: inspect });
    } catch {
      finish({ error: "unsupported" });
    }
  });
}
function outputName(item, format, used) {
  const stem =
    [
      ...item.file.name
        .replace(/\.[^.]+$/, "")
        .replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, "_"),
    ]
      .slice(0, 55)
      .join("") || "photo";
  const ext = { JPEG: "jpg", WebP: "webp", PNG: "png" }[format];
  let name = stem + "-fit." + ext,
    i = 2;
  while (used.has(name.normalize().toLowerCase()))
    name = stem + "-fit-" + i++ + "." + ext;
  used.add(name.normalize().toLowerCase());
  return name;
}
async function runBatch(inspect = false) {
  invalidateBatch();
  const job = (batchJob = new AbortController());
  const queue = batch.filter((x) =>
    inspect ? !x.preview && !x.error : x.meta,
  );
  const names = new Set();
  busy = !inspect;
  for (const [index, item] of queue.entries()) {
    currentItem = item;
    status(
      inspect ? "reading" : "working",
      num(index + 1) + " / " + num(queue.length),
    );
    render();
    const data = await processItem(item, inspect, job.signal);
    if (job.signal.aborted) return;
    if (inspect) {
      item.error = data.error;
      if (data.input) {
        item.meta = data.input;
        item.preview = URL.createObjectURL(data.thumb);
        if (data.input.alpha && $("format").value === "JPEG")
          document.querySelector("details").open = true;
      }
    } else if (
      data.error ||
      !data.output?.blob.size ||
      data.output.blob.size > limit()
    ) {
      item.failure = data.error || "fail";
    } else {
      const out = data.output;
      item.result = {
        ...out,
        name: outputName(item, out.format, names),
        url: URL.createObjectURL(out.blob),
        preview: URL.createObjectURL(out.thumb),
      };
    }
  }
  currentItem = null;
  const ready = batch.filter((x) => x.result).map((x) => x.result);
  if (!inspect && ready.length) {
    status("packing");
    render();
    try {
      const zip = await photoArchive(ready, job.signal);
      if (job.signal.aborted) return;
      $("zip").href = URL.createObjectURL(zip);
      status("batchReady");
    } catch {
      if (job.signal.aborted) return;
      status("zipFailed");
    }
  } else status(inspect && batch.some((x) => x.meta) ? "" : "batchFailed");
  batchJob = null;
  busy = false;
  render();
  if (!inspect) $("status").scrollIntoView({ block: "start" });
}

// ZIP32, stored entries. Already encoded images need no additional compression.
// UTF-8 filenames and CRC-32 protect Persian names and verify extracted bytes.
async function photoArchive(results, signal) {
  const table = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let i = 0; i < 8; i++)
      value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    return value;
  });
  const files = [],
    directory = [];
  let offset = 0,
    directorySize = 0;
  function record(length, signature) {
    const view = new DataView(new ArrayBuffer(length));
    view.setUint32(0, signature, true);
    return view;
  }
  for (const { blob, name } of results) {
    let crc = -1;
    for (let pos = 0; pos < blob.size; pos += 1048576) {
      if (signal.aborted) throw "cancel";
      const chunk = new Uint8Array(
        await blob.slice(pos, pos + 1048576).arrayBuffer(),
      );
      for (const b of chunk) crc = (crc >>> 8) ^ table[(crc ^ b) & 255];
    }
    const bytes = new TextEncoder().encode(name);
    const header = record(30, 0x04034b50);
    header.setUint16(4, 20, true);
    header.setUint16(6, 0x800, true);
    header.setUint16(12, 33, true); // 1980-01-01, no source timestamps
    header.setUint32(14, ~crc, true);
    header.setUint32(18, blob.size, true);
    header.setUint32(22, blob.size, true);
    header.setUint16(26, bytes.length, true);
    const entry = record(46, 0x02014b50);
    entry.setUint16(4, 20, true);
    new Uint8Array(entry.buffer).set(new Uint8Array(header.buffer, 4), 6);
    entry.setUint32(42, offset, true);
    files.push(header, bytes, blob);
    directory.push(entry, bytes);
    offset += 30 + bytes.length + blob.size;
    directorySize += 46 + bytes.length;
  }
  const end = record(22, 0x06054b50);
  end.setUint16(8, results.length, true);
  end.setUint16(10, results.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...files, ...directory, end], { type: "application/zip" });
}
