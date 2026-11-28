export const PASS_CLICKS_ID = 'live.passClicks';

export interface LiveMenuEntry {
  id?: string;
  label: string;
  checked?: boolean;
  separator?: boolean;
}

export function liveMenu(
  passClicks: boolean,
): ({ separator: true } | { id: string; label: string; checked: boolean })[] {
  return [
    { id: 'window.maximize', label: 'Maximizar', checked: false },
    { id: 'window.fullScreen', label: 'Tela cheia', checked: false },
    { id: 'window.compact', label: 'Tamanho compacto', checked: false },
    { id: 'window.toggleAlwaysOnTop', label: 'Sempre na frente', checked: true },
    { id: PASS_CLICKS_ID, label: 'Deixar os cliques passarem', checked: passClicks },
    { separator: true },
    { id: 'window.hide', label: 'Ocultar', checked: false },
  ];
}

export function livePage(name: string): string {
  const title = name.replace(/[<>&"]/gu, '');
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>${title}</title>
<style>
html,body{margin:0;height:100%;background:transparent;font:13px -apple-system,sans-serif;overflow:hidden}
.face{position:absolute;inset:8px;border-radius:16px;background:rgba(18,20,28,.88);color:#e8eef8}
.name{position:absolute;left:14px;top:10px;opacity:.75}
canvas{position:absolute;inset:28px 12px 10px 12px;width:calc(100% - 24px);height:calc(100% - 38px)}
</style></head>
<body><div class="face"><div class="name">${title}</div><canvas id="line"></canvas></div>
<script>
const token = new URLSearchParams(location.hash.slice(1)).get('token') || '';
history.replaceState(null, '', location.pathname + location.search);
const canvas = document.getElementById('line');
const context = canvas.getContext('2d');
let input = 0, output = 0, phase = 0;
function draw() {
  const width = canvas.width = canvas.clientWidth * devicePixelRatio;
  const height = canvas.height = canvas.clientHeight * devicePixelRatio;
  context.clearRect(0, 0, width, height);
  const amplitude = Math.min(1, Math.max(input, output) * 4) * height * 0.45 + height * 0.02;
  context.strokeStyle = output > input ? '#7fd1ff' : '#9cf0b4';
  context.lineWidth = 2 * devicePixelRatio;
  context.beginPath();
  for (let x = 0; x <= width; x += 4) {
    const y = height / 2 + Math.sin(x / 18 + phase) * amplitude * Math.sin(Math.PI * x / width);
    x === 0 ? context.moveTo(x, y) : context.lineTo(x, y);
  }
  context.stroke();
  phase += 0.25;
  requestAnimationFrame(draw);
}
draw();
fetch('/levels', { headers: { Authorization: 'Bearer ' + token } }).then(async (response) => {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffered += decoder.decode(value, { stream: true });
    const lines = buffered.split('\\n');
    buffered = lines.pop();
    for (const line of lines) {
      if (!line) continue;
      const levels = JSON.parse(line);
      input = levels.input; output = levels.output;
    }
  }
});
</script></body></html>`;
}
