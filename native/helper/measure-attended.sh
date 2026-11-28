#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
app="$here/build/Crowd Control.app"
measure="$here/.build/release/crowd-control-helper-measure"
data_dir="${TMPDIR:-/tmp}/cch-attended-$$"
results="$here/build/attended-$(date +%Y%m%d-%H%M%S).log"
helper_pid=""

say_step() { printf '\n=== %s ===\n' "$1" | tee -a "$results"; }
tell() { printf '%s\n' "$1"; }
record() { printf '%s\n' "$1" | tee -a "$results"; }
wait_enter() { read -r -p "$1 [Enter] " _; }
ask_yes_no() {
  local answer
  read -r -p "$1 [s/n] " answer
  record "$1 -> ${answer:-sem resposta}"
}
control() {
  local params="${2:-}"
  [[ -n "$params" ]] || params='{}'
  python3 - "$data_dir/control.sock" "$1" "$params" <<'PY'
import json, socket, sys
path, command, params = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
client = socket.socket(socket.AF_UNIX)
client.settimeout(30)
client.connect(path)
client.sendall((json.dumps({"id": 1, "command": command, "params": params}) + "\n").encode())
buffer = b""
while True:
    buffer += client.recv(65536)
    for line in buffer.split(b"\n")[:-1]:
        message = json.loads(line)
        if message.get("id") == 1:
            print(json.dumps(message, ensure_ascii=False))
            sys.exit(0)
PY
}
cdhash() { codesign --display --verbose=3 "$app" 2>&1 | sed -n 's/^CDHash=//p' | head -n 1; }
launch() {
  "$here/launch.sh" "$data_dir" --owner-pid $$ | tee -a "$results"
  helper_pid="$(head -n 1 "$data_dir/helper.lock")"
}
quit_helper() {
  [[ -S "$data_dir/control.sock" ]] && control helper.quit >/dev/null || true
  sleep 1
}
cleanup() {
  quit_helper
  rm -rf "$data_dir"
}
trap cleanup EXIT

tell "Medição com o microfone e os alto-falantes de verdade. Leva uns 15 minutos."
tell "Você precisa estar na frente do Mac, num lugar quieto, com o som num volume normal."
tell "Os resultados vão para: $results"
wait_enter "Pronto para começar?"

say_step "0. Construir o app com assinatura ad hoc"
CROWD_CONTROL_HELPER_BUNDLE_VERSION=1 "$here/scripts/build-app.sh" | tee -a "$results"
(cd "$here" && swift build -c release --product crowd-control-helper-measure >/dev/null)
first_hash="$(cdhash)"
record "cdhash do primeiro build: $first_hash"

say_step "1. O diálogo de permissão do microfone"
launch
record "pai do processo (1 = launchd, aberto pelo LaunchServices): $(ps -o ppid= -p "$helper_pid")"
record "estado antes: $(control permissions.status '{"includeNotifications": false}')"
tell "Agora vai aparecer um diálogo do macOS pedindo o microfone."
tell "Confira o nome no diálogo: ele deve dizer \"Crowd Control\", não \"Code\" nem \"Terminal\"."
tell "O texto embaixo deve ser: \"O Crowd Control usa o microfone para ouvir a chamada do assistente e os seus pedidos. O áudio fica neste Mac.\""
tell "Clique em \"Permitir\"."
wait_enter "Pronto para ver o diálogo?"
record "resposta do pedido: $(control permissions.request '{"which": "microphone"}')"
ask_yes_no "O diálogo mostrou o nome \"Crowd Control\"?"
ask_yes_no "O texto do diálogo era o do Crowd Control, em português?"
record "estado depois: $(control permissions.status '{"includeNotifications": false}')"

say_step "2. O ponto laranja acende e apaga"
tell "Olhe para a barra de menus, no canto de cima à direita."
tell "O microfone vai abrir por 8 segundos. O ponto laranja deve acender."
tell "Enquanto ele estiver aceso, abra a Central de Controle: o nome do app que usa o microfone deve ser \"Crowd Control\"."
wait_enter "Pronto?"
"$measure" listen --data-dir "$data_dir" --voice-processing off --seconds 8 | tee -a "$results"
ask_yes_no "O ponto laranja acendeu enquanto o microfone estava aberto?"
ask_yes_no "A Central de Controle mostrou \"Crowd Control\"?"
tell "O microfone acabou de fechar. Aperte Enter no instante em que o ponto laranja apagar."
started_wait=$(date +%s)
wait_enter "O ponto apagou?"
record "segundos entre o fim da captura e o Enter: $(( $(date +%s) - started_wait ))"
ask_yes_no "O ponto laranja apagou de vez (sem voltar)?"

say_step "3. O cancelamento de eco"
tell "Fique em silêncio. O Mac vai tocar dois tons alternados por 3 segundos, duas vezes."
tell "Na primeira, sem o modo de voz. Na segunda, com o modo de voz (cancelamento de eco)."
tell "O número que importa é aboveBaselineDb: quanto o som dele aparece no microfone acima do silêncio."
wait_enter "Pronto? Não fale até o fim desta etapa."
record "sem modo de voz: $("$measure" echo --data-dir "$data_dir" --voice-processing off)"
sleep 1
record "com modo de voz: $("$measure" echo --data-dir "$data_dir" --voice-processing on)"
tell "Compare os dois aboveBaselineDb. Quanto mais baixo o segundo, mais eco o modo de voz tirou."

say_step "3b. Quando a voz dele soa de verdade (linha do tempo)"
tell "Fique em silêncio. O Mac vai tocar um estalo curto, duas vezes: sem e com o modo de voz."
tell "O microfone ouve o estalo, e o script compara a hora em que ele foi ouvido com a hora prevista pelo ajudante."
tell "O número que importa é estimateErrorMs: quanto a estimativa de latência erra. Perto de zero é bom."
wait_enter "Pronto? Não fale até o fim desta etapa."
record "linha do tempo sem modo de voz: $("$measure" loopback --data-dir "$data_dir" --voice-processing off 2>&1)"
sleep 1
record "linha do tempo com modo de voz: $("$measure" loopback --data-dir "$data_dir" --voice-processing on 2>&1)"
tell "Se aparecer found=false, o microfone não ouviu o estalo: aumente o volume e rode o script de novo."

say_step "4. O som dos outros aplicativos abaixa?"
tell "Comece a tocar uma música em outro app (Música, Spotify ou um vídeo), num volume confortável."
wait_enter "A música está tocando?"
for config in "off min on" "on min on" "on min off" "on default off" "on max off"; do
  read -r voice level advanced <<<"$config"
  tell "Configuração: modo de voz=$voice, abaixamento=$level, avançado=$advanced. Ouça a música por 8 segundos. Fale uma frase no meio."
  wait_enter "Pronto?"
  "$measure" listen --data-dir "$data_dir" --voice-processing "$voice" --ducking-level "$level" --advanced-ducking "$advanced" --seconds 8 >>"$results"
  read -r -p "Quanto a música abaixou? (0 = nada, 1 = pouco, 2 = muito) " ducked
  record "modo de voz=$voice abaixamento=$level avançado=$advanced -> música abaixou: ${ducked:-?}"
done
tell "Pode parar a música."

say_step "5. Calar a voz nos alto-falantes"
tell "O Mac vai tocar um tom por 1 segundo e então mandar parar."
wait_enter "Pronto?"
record "play.stop: $("$measure" stop --data-dir "$data_dir")"
ask_yes_no "O som parou na hora, sem um pedaço a mais?"

say_step "6. Outro aplicativo usando o microfone"
tell "Abra um app que grave o microfone: o Gravador (Voice Memos) gravando, o FaceTime, ou uma chamada do Meet."
tell "Você tem 60 segundos. O assistente deve ver esse app na lista."
record "$("$measure" wait-mic-user --data-dir "$data_dir" --seconds 60 2>&1)"
tell "Pode fechar a gravação ou a chamada."

say_step "6b. A janela do assistente"
face_page="$data_dir/face.html"
cat >"$face_page" <<'HTML'
<!doctype html><html><head><style>
html,body{margin:0;height:100%;background:transparent;font:14px -apple-system}
.face{position:absolute;inset:12px;border-radius:14px;background:rgba(20,20,28,.85);color:#fff;display:flex;align-items:center;justify-content:center}
.line{width:70%;height:3px;background:#5ad;animation:breathe 1.6s ease-in-out infinite}
@keyframes breathe{50%{transform:scaleY(6)}}
</style></head><body><div class="face"><div class="line"></div></div></body></html>
HTML
webkit_before="$(pgrep -f 'com.apple.WebKit' | sort)"
record "janela: $(control window.show "{\"url\": \"file://$face_page\", \"token\": \"teste-local\"}" | cut -c1-200)"
sleep 3
webkit_after="$(pgrep -f 'com.apple.WebKit' | sort)"
new_webkit="$(comm -13 <(echo "$webkit_before") <(echo "$webkit_after"))"
total_kb=0
for pid in $new_webkit; do
  kb="$(footprint -p "$pid" 2>/dev/null | sed -n 's/.*phys_footprint: *\([0-9.]*\) *\([KMG]B\).*/\1 \2/p' | head -n 1)"
  record "processo do WebKit $pid ($(ps -o comm= -p "$pid" | xargs basename)): $kb"
done
record "memória do ajudante com a janela: $(footprint -p "$helper_pid" 2>/dev/null | grep -m1 phys_footprint)"
tell "Uma janela pequena deve aparecer no canto de baixo à direita, com uma linha que respira."
ask_yes_no "A janela apareceu sem tirar o foco do app em que você estava?"
tell "Abra o TextEdit e comece a digitar. Com a janela à vista, clique na BORDA da janela (a faixa fina da beirada)."
ask_yes_no "O texto continuou indo para o TextEdit depois do clique na borda?"
tell "Clique no MEIO da janela."
ask_yes_no "O clique no meio passou para o app de baixo?"
tell "Arraste a janela pela borda para outro canto."
ask_yes_no "A janela se moveu?"
tell "Ponha outro app em tela cheia (botão verde) e vá até ele."
ask_yes_no "A janela aparece por cima do app em tela cheia?"
tell "Passe para outra mesa do Mission Control (três dedos para o lado)."
ask_yes_no "A janela foi junto para a outra mesa?"
tell "Volte para a mesa de antes e saia da tela cheia do outro app."
tell "Clique com o botão direito na borda da janela."
ask_yes_no "Apareceu o menu: Maximizar, Tela cheia, Tamanho compacto, Sempre na frente, Ocultar?"
tell "Segure Option e clique com o botão direito no meio da janela."
ask_yes_no "O menu apareceu também assim?"
tell "Escolha Maximizar no menu."
ask_yes_no "A janela virou uma janela normal, grande, com barra de título?"
tell "Clique com o botão direito dentro da janela e escolha Tela cheia. Ela vai para uma mesa só dela."
wait_enter "A janela está em tela cheia?"
tell "Agora um som de 12 segundos começa. Enquanto ele toca, passe para outra mesa e volte."
record "som durante a troca de mesa: $("$measure" tone --data-dir "$data_dir" --seconds 12 2>&1 | cut -c1-200)"
ask_yes_no "O som tocou sem cortes enquanto você trocava de mesa?"
tell "Clique com o botão direito e escolha Tamanho compacto."
ask_yes_no "A janela saiu da tela cheia e voltou a ser a janela pequena?"
record "estado da janela: $(control window.state | cut -c1-300)"
control window.hide >/dev/null

say_step "7. A permissão sobrevive a um novo build?"
quit_helper
tell "Agora o app é reconstruído com outra versão. Com assinatura ad hoc, o cdhash muda."
CROWD_CONTROL_HELPER_BUNDLE_VERSION=2 "$here/scripts/build-app.sh" | tee -a "$results"
record "cdhash do segundo build: $(cdhash) (antes: $first_hash)"
launch
record "estado depois do novo build (ad hoc): $(control permissions.status '{"includeNotifications": false}')"
tell "Se o microfone voltou a \"notDetermined\", a permissão se perdeu, como a ADR-0036 prevê para a assinatura ad hoc."
tell "Abra Ajustes do Sistema > Privacidade e Segurança > Microfone e veja quantas linhas \"Crowd Control\" aparecem."
ask_yes_no "Aparece mais de uma linha \"Crowd Control\", ou uma linha ligada que não vale mais?"

if [[ -n "${CROWD_CONTROL_HELPER_SIGN_IDENTITY:-}" ]]; then
  say_step "8. A mesma prova com o certificado próprio"
  quit_helper
  tell "Agora o app é assinado com \"$CROWD_CONTROL_HELPER_SIGN_IDENTITY\"."
  CROWD_CONTROL_HELPER_BUNDLE_VERSION=3 "$here/scripts/build-app.sh" | tee -a "$results"
  launch
  tell "Clique em \"Permitir\" se o diálogo aparecer."
  record "pedido: $(control permissions.request '{"which": "microphone"}')"
  quit_helper
  CROWD_CONTROL_HELPER_BUNDLE_VERSION=4 "$here/scripts/build-app.sh" | tee -a "$results"
  launch
  record "estado depois do novo build (certificado próprio): $(control permissions.status '{"includeNotifications": false}')"
  tell "Com o certificado próprio, o microfone deve continuar \"granted\" sem diálogo novo."
else
  tell "Para provar o certificado próprio, crie o certificado (passo da ADR-0036) e rode de novo com CROWD_CONTROL_HELPER_SIGN_IDENTITY definido."
fi

say_step "Fim"
tell "Os resultados ficaram em $results. Mande esse arquivo para quem vai escrever as medições."
