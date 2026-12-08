import { encodings } from './encoding.mjs';

const MAX_BYTES = 8 * 1024 * 1024;
const fileInput = document.getElementById('file');
const select = document.getElementById('encoding');
const status = document.getElementById('status');
const preview = document.getElementById('preview');
let current;
let requestId = 0;

for (const [label, name] of Object.entries({...encodings,'utf-16le':'UTF-16 LE','utf-16be':'UTF-16 BE'})) {
  select.add(new Option(name,label));
}
select.value = 'utf-8';

function render() {
  if (!current) return;
  preview.textContent = new TextDecoder(select.value).decode(current.bytes);
  status.textContent = current.name + ' · ' + current.bytes.byteLength.toLocaleString() + ' bytes';
}

async function open(file) {
  if (!file) return;
  const id = ++requestId;
  current = undefined;
  preview.textContent = '';
  if (file.size > MAX_BYTES) {
    status.textContent = '檔案超過 8 MiB，未讀取。';
    return;
  }
  status.textContent = '讀取中…';
  try {
    const bytes = await file.arrayBuffer();
    if (id !== requestId) return;
    current = {name:file.name,bytes};
    render();
  } catch {
    if (id === requestId) status.textContent = '無法讀取此檔案。';
  }
}
select.addEventListener('change',render);
fileInput.addEventListener('change',()=>void open(fileInput.files[0]));
document.addEventListener('dragover',e=>e.preventDefault());
document.addEventListener('drop',e=>{
  e.preventDefault();
  void open(e.dataTransfer?.files[0]);
});
