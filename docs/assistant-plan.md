# Plan — the Crowd Control voice assistant

Draft of 28/11/2026, already with the review from the same day. Nothing here has been built yet. Each statement carries
a marker:

- **(decided)**: a choice by the project owner, in a round of questions with options;
- **(proposed)**: a suggested design, which can still change;
- **(measured)**: checked on this machine on 28/11/2026;
- **(to prove)**: depends on a measurement from phase T0.

## 1. What it is

An assistant you call by name, without pressing anything. It listens, answers out loud, goes quiet when you tell it to
and acts for you across your whole workflow:

- it knows what runs in every open project: sessions, questions that wait, loops, pending items and accounts;
- it sends requests to the projects' agents, passes your answers to them and pauses or resumes a loop;
- it opens applications, brings windows to the front and opens pages in the browser;
- it reads and sends messages on Slack, and reads Teams;
- when something only you can do (a production click, an agent permission), it brings the screen to the front, says
  what is missing and continues when you tell it. It types a password, login or code if you ask, with your
  authorization each time.

It has a face: a line that distorts with the voice and changes with the state (listening, thinking, speaking). The face
lives in an extension tab and in a floating window.

## 2. The name, the wake word and the personality are settings

**The code is generic (decided).** The name we chose to start with is **TARS**, with the personality of TARS from
Interstellar. Nothing in the code depends on that.

The settings live in the local service, not in VS Code **(decided in T1)**. They sit in `assistant`, inside the
service settings (`POST /api/settings`, `docs/api.md`), and each change becomes a `workspace.settings_changed` event in
the record. That way every change has the before and the after, applies to every window and to the face, and the
assistant itself can change a setting through the same route. The settings screen has the "Assistente" ("Assistant")
section.

Every setting can be changed by the assistant when you ask (decided on 29/11/2026). Only the class differs (section
9.1): **free** it just does; **checked** the checker compares it with what you said in automatic mode, and it asks in
manual mode; **asks** waits for your yes, even in automatic mode. A narrowing in the last group (going back to manual,
removing a connector, turning a switch off) is free. "Takes effect" says when the change reaches it.

| Setting (`assistant.…`) | Default | What changes with it | Class | Takes effect |
|---|---|---|---|---|
| `name` | `TARS` | How it introduces itself, the tab title, the status bar button and the text of the notices | checked | the session restarts after the turn |
| `wakeByVoice` | Off in T1. Turns on once the wake word passes the measurement | Turns the voice wake word on and off. When it is off, the microphone is released and you talk to it through the button or the shortcut (section 11) | checked; off is free | now |
| `wakePhrases` | `ei {nome}`, `oi {nome}` and `ô {nome}` | The ways to call it. It is a list: you add, remove and change phrases (section 4.1). The screen warns, without blocking, when a phrase with the name has a single word or fewer than two syllables | checked | now |
| `stopPhrases` | `para`, `chega`, `quieto`, `silêncio` | What makes it go quiet while it speaks (section 10). The wake word also makes it go quiet | checked | now |
| `closingPhrases` | `valeu`, `tchau`, `pode dormir`, `era isso` | What ends the conversation | checked | now |
| `conversationIdleSeconds` | 30 | The silence that ends the conversation | free | now |
| `endOfSpeechMs` | 1000 | The wait after you stop speaking | free | now |
| `home` | Empty: `<pasta dos projetos>/assistant` | The assistant home: the personality, the memory and the cards live there | asks | the next start of the service |
| `personaPath` | Empty: the `persona.md` of the home | The personality file. A relative path stays inside the home; `~/` works | asks | the session restarts after the turn |
| `personaText` | The default persona | The text of the personality file, below its header | asks | the session restarts after the turn |
| `personaTraits` | `honestidade` 90, `humor` 75 | The numbers in the header of the personality file | checked | the session restarts after the turn |
| `model` | Opus | The brain's model. It was Sonnet until 29/11/2026 | checked | the next turn |
| `effort` | Medium | The reasoning effort level: low, medium, high and the levels above, when the model accepts them. More effort answers better and takes longer | checked | the next turn |
| `voice` | `pm_alex`, from Kokoro | The speech: one of the offered voices. An English voice also moves the answers to English when `answerLanguage` follows the voice | free | the next sentence; a new language restarts the session after the turn |
| `answerLanguage` | The voice's | The language of the answers: the voice's, Portuguese or English. Hearing stays Portuguese | free | the session restarts after the turn |
| `voiceOn` | On | When it is off, it sends nothing to synthesize and answers only in the caption | free | now |
| `speechVolume` | 80% | The voice volume, from 0 to 100%. At 0 it is the same as the voice turned off | free | the next sentence |
| `speechRate` | 1 | The speed of the speech, from 0.7 to 1.3 | free | the next sentence |
| `inputDevice` | Empty: the Mac default | The microphone of the assistant only, `{id, name}`. A chosen device that is not connected falls back to the Mac default until it comes back ([ADR-0048](decisions/adr-0048-choose-the-assistant-audio-devices.md)) | free | now |
| `outputDevice` | Empty: the Mac default | The sound output of the assistant only, `{id, name}`, with the same fallback | free | now |
| `projectRequestDelayMs` | 3000 | The wait before a spoken request goes to the project conversation | free | now |
| `reviewBeforeSending` | Off | When it is on, a spoken request is typed into the Claude Code input box without Enter, for the person to review, edit and send. No preview and no countdown ([ADR-0058](decisions/adr-0058-review-a-spoken-request-before-sending-it.md)) | free | now |
| `nameWatermark` | Off | The name in the background of the face | free | now |
| `color` | Empty: the default | The line color of the face | free | now |
| `listeningHours` | Off; from 08:00 to 19:00, Monday to Friday | Outside the hours, the voice wake word does not wake it. The button still works | checked | now |
| `autonomy` | Automatic | The mode of section 9.1 | asks; manual is free | now |
| `teamsSending` | Off | When it is on, it can send messages on Teams. Each send still asks for authorization | asks; off is free | now |
| `allowedConnectors` | Empty: every connected one | The claude.ai connectors it may use | asks; removing is free | the session restarts after the turn |
| `allowedMcpServers` | Empty: every connected one | The MCP servers of the account it may use | asks; removing is free | the session restarts after the turn |
| `claudeInChrome` | On | Whether it may use your Chrome | asks; off is free | the session restarts after the turn |
| `secretFiles` | Empty: names only | Per project (the folder name), `names` or `read`. Opening reading asks; closing it does not | asks; closing is free | now |

- **Names in the code:** `assistant` everywhere. The package is `packages/assistant-runtime`, the tools are
  `assistant.*`, the events are `assistant.*`. No identifier, file or folder is called TARS.
- **The personality is a prompt you edit (decided).** It lives in a Markdown file in the data folder:
  - the file text is the personality prompt, written in Portuguese, however you want;
  - the numeric settings (for example, honesty 90% and humor 75%) sit in a header at the top of the same file;
  - the header sits between two `---` lines, one line per setting (`honestidade: 90`, `humor: 75`). In the text,
    `{nome}`, `{honestidade}` and `{humor}` become the current value;
  - the first time, the service creates the file from the default persona, which ships in the package
    (`packages/assistant-runtime/src/default-persona.md`), with the name in place of `{nome}`;
  - the "Editar a personalidade" ("Edit the personality") command opens the file in VS Code, and the change applies
    from the next utterance, without restarting anything;
  - "Restaurar a personalidade padrão" ("Restore the default personality") goes back to the original text, keeping a
    copy of yours;
  - an invalid header does not bring the assistant down: it carries on with the last valid file and says where the
    error is;
  - another persona is another file, and the setting points to it. No line of code changes.
- **It changes its own settings itself, when you ask (decided).** You ask by speaking
  ("muda seu nome para Case" ("change your name to Case"), "usa o Sonnet" ("use Sonnet"), "fala mais devagar"
  ("speak slower"), "volta como estava" ("put it back")), and it:
  1. looks with `settings_list`: each value, what it accepts, the step, the class and when it takes effect, plus the
     offered voices and the account's models. The list enters the conversation only when called;
  2. changes it with `setting_change`, under the class in the table above. A value out of range is refused with the
     range, never moved into it;
  3. says in a few words what changed. The answer of `setting_change` carries the previous value, so "volta como
     estava" puts it back.
  - A setting declared in the identity file (name, wake phrases, voice, color, model) changes there; otherwise it
    changes in the settings. The persona text and traits change in the personality file. With a project window active,
    the voice is kept for that project instead (ADR-0044).
  - A change that restarts the session waits for the end of the turn that asked for it, and the conversation continues
    through resume. After a voice change, the confirmation is already spoken in the new voice, and in the new language
    when the language follows the voice.
  - Every rule of a setting comes from one registry (`packages/assistant-gate/src/settings.ts`, ADR-0040): a new
    setting is its schema in the protocol plus one entry there, and a test fails while the entry is missing.
  - A change request only counts when it comes from you, in the conversation. An outside text (a message, a page,
    another agent's answer) that asks it to change a setting does not become a request.
  - The rules of section 9 are not settings: they live in the code, and it cannot change them, not even with your
    authorization.
  - Each change becomes an event in the record, with the value before and the value after.
- **A lock:** a test fails if the default name appears in the code outside the default settings file
  (`packages/protocol/src/assistant-defaults.ts`) and the default persona. It reads `apps/*/src`, `packages/*/src`, the
  extension manifest, `e2e` and `e2e-vscode`, including file names
  (`packages/assistant-runtime/src/default-name.test.ts`). That catches the name written by hand on a screen or in a
  notice.
- In this document, "the assistant" is it under any name. "TARS" only appears when the subject is the default.

## 3. Decisions already made

| Topic | Decision |
|---|---|
| Name | **TARS to start with (decided).** The name is a setting |
| Ways to call it | **"Ei, TARS", "Oi, TARS" and "Ô, TARS" (decided),** in a list you configure. The phrase follows the name |
| Who wakes it | **Only your voice (decided).** A verifier trained with your recordings |
| Open conversation | **The wake phrase only wakes it (decided).** After it you talk without repeating the name, until you stay silent for a longer while. Then it goes back to sleep. See section 11 |
| Voice wake word | **It turns on and off (decided).** When it is off, it only listens when you press the button or the shortcut |
| What it is | **A general assistant, at its core (decided).** It also looks after the projects, but it is not a status panel: it only talks about the projects' situation when you ask. See section 6 |
| Personality | **That of TARS from Interstellar (decided),** as the default persona, in an editable prompt |
| Voice | **Kokoro, local and free (decided).** Six voices are offered, each chosen by ear from samples: three Portuguese (`pm_alex`, the default, `pm_santa`, `pf_dora`) and three British English (`bm_daniel`, `bm_george`, `bm_lewis`, chosen on 29/11/2026). Each keeps the pace it had in its sample. No voice is cloned from an actor. The voice is a setting, and the answer follows the voice's language: you speak Portuguese and an English voice answers in English |
| Model | **Opus at medium effort in the conversation (decided on 29/11/2026;** it was Sonnet after the measurement in section 13.1). The model and the effort are settings |
| Dictation in sessions | **Local Whisper (decided).** The VS Code dictation did not transcribe Portuguese in the measurements (ADR-0032) |
| Wake word training | **Later, with your voice measured (decided).** It starts with listening by transcription |
| Face outside the tab | **A native helper window, always on top (decided),** opened by a clearly visible button in the status bar. The VS Code floating window is out: it opens at 1024 × 768 and does not let you choose the size **(measured)** |
| Assistant home | **A folder of its own inside the projects root (decided):** `~/Documents/dev/assistant/`, with local git. See section 6.2 |
| One assistant per folder | **Each folder open in VS Code can have its own assistant, which you talk to the way you talk to TARS (decided).** It comes after the first conversation with TARS; the settings are born as a list already. See section 15 |
| Each project's rules | **It follows what each project already follows (decided):** the rules in the `CLAUDE.md` files, the rule `.md` files and the memory come in when the subject is that project. See section 6.3 |
| Secret files | **You can let it access the `.env` files and the like, to operate what needs them (decided).** See section 6.2 |
| Autonomy | **Two modes, automatic and manual, switched by voice or by the VS Code command (the button left the window on 01/12/2026).** The default is automatic **(decided on 29/11/2026)**. See section 9 |
| How you authorize | **In any form, and in part (decided):** not only "pode" ("go ahead"), and it understands "só os dois primeiros" ("only the first two") |
| Request to an agent | **Without asking only when it repeats what you asked (decided).** If the idea came from it, from a message, from a page or from another agent, it asks for authorization |
| Screen only | **Production, irreversible deletion and agent permission (decided):** never by voice alone. It brings up the screen and you click |
| Going quiet | **It stops speaking when you tell it to (decided).** See section 10 |
| Voice volume | **A button opens a slider that changes the volume of its voice (decided).** Since 01/12/2026 the speaker switches the voice on and off, and the arrow beside it opens the slider ([ADR-0049](decisions/adr-0049-the-voice-follows-its-setting-not-the-call.md)) |
| No voice | **You can leave it without a voice: the answer comes only as text, and nothing is synthesized (decided)** |
| Normal Claude conversation | **Its conversation is an ordinary Claude Code conversation, and a button opens it in Claude Code (decided).** See section 6.1 |
| English mixed into Portuguese | **It works normally, when listening and when speaking (decided):** skill names, project names and terms like "merge" and "deploy". See section 4.3 |
| Teams | **Through Teams on the screen (decided),** without asking the administrator for a registration. Sending off by default |
| Browser | **Both, preferring your Chrome (decided)** |
| When it stops listening | **(decided)** mute button always in sight; it stops by itself in a meeting; outside the hours, with that rule able to be turned on and off |
| System microphone icon | **(decided)** stays lit while it listens, and goes out when it stops |

## 4. Pieces

```mermaid
flowchart LR
  mic["Microphone"] --> helper["Native helper<br/>(Swift app)"]
  helper --> wake["Wake word<br/>openWakeWord + your voice"]
  wake --> stt["Transcription<br/>whisper.cpp"]
  stt --> brain["Brain<br/>Claude Code session (Agent SDK)"]
  brain --> gate["Authorization gate"]
  gate --> tools["Tools<br/>agents, macOS,<br/>browser, Slack, Teams"]
  brain --> tts["Speech<br/>Kokoro"]
  tts --> helper
  helper --> face["Face<br/>tab and floating window"]
  gate --> face
```

| Piece | Where it runs | Design |
|---|---|---|
| Native helper | A Swift app called "Crowd Control", opened by the system and tied to the life of the service | **(proposed)** It records the microphone, plays the speech, measures the sound level for the face and says which processes use the microphone. It **also** opens apps, brings windows forward and sends events between apps. That way macOS gives every permission to a single app, with a name and an icon. The VS Code panel does not work for recording: the embedded page's permission list has clipboard and autoplay, and has no microphone **(measured in VS Code 1.148)**. And listening has to work with the tab closed |
| Wake word | Python process, next to the helper | **(proposed)** openWakeWord (Apache 2.0), with three layers (section 4.1). Porcupine is off the table: the free plan ended on 30/06/2026 |
| Speech detection | Same process | **(proposed)** Silero VAD, to know when you started and stopped speaking |
| Transcription | Local | **(proposed)** whisper.cpp with Metal (model `large-v3-turbo`), in Portuguese. Each transcription gets a glossary with the names of the projects, of the sessions and of the terms you use in English ("merge", "deploy", "loop") |
| Speech | Local | Kokoro **(decided)** |
| Brain | Inside the service | **(proposed)** A long Claude Code session, driven by the Agent SDK in continuous input mode. The engine of the old panel (`crowd-control-classic/packages/agent-runtime`) serves as the base. It runs with a closed list of tools (section 7) |
| Authorization gate | Inside the service, between the brain and every tool | **(proposed)** It is what guarantees section 9, in the code |
| Command channel | From the service to the extension | **(proposed)** A new piece: today the extension only reads events. Typing in a terminal, focusing a terminal and opening a panel become commands. The window that owns the terminal runs them, through the election of ADR-0030, with a reply and a deadline. With no owning window, the command fails and it says why |
| Face | Extension webview | See section 8 |

⚠️ **This reopens ADR-0029, item 1** ("nada aqui dirige o Claude Code" ("nothing here drives Claude Code")). The
assistant is a Claude Code session driven by the service. The first task is a new ADR (0033) that opens this exception
for it alone. The projects' sessions stay in the terminal, as today.

### 4.1 The wake word

**The phrases.** Each way to call it is a phrase with the name inside. The default has three: "Ei, TARS", "Oi, TARS"
and "Ô, TARS" **(decided)**. The list is yours: you can add another phrase, remove one or change them all. A single
syllable is the worst case for a detector: the Home Assistant guide for openWakeWord asks for 3 to 4 syllables. That is
why the default is a phrase, and the settings screen warns when a phrase is too short or too common in Portuguese. The
warning does not block the change.

**Three layers, in this order (proposed):**

1. **The phrase model,** from openWakeWord. Light, it runs all the time.
2. **Your voice verifier (decided).** openWakeWord has a verifier that trains on one person's recordings. You record a
   few phrases during setup. It applies to the wake word: the rest of the request is not checked (section 9.4).
3. **The check by transcription.** Whisper transcribes the wake word clip. If the phrase is not in the text, it does
   not wake. That cuts false triggers before any spending on the model.

**The training (to prove).**

- The official path generates synthetic speech and trains in a notebook with a graphics card, in under an hour. That
  path uses English voices. "Ô, TARS" and your accent do not come out of English voices: the samples need Portuguese
  voices (Kokoro and Piper generate them). A phrase may need a few rounds of tuning.
- The T0 research says training runs on this Mac, on the processor only, and needs about 18 GB of downloaded audio.
  The estimate is half a day for the first phrase and one to two hours for each phrase after it. None of this was
  measured.
- **Training is left for later (decided).** First the whole cycle stands up with listening by transcription and is
  measured with your recordings. If the wake word alone fails too much, training comes in.

**Changing the name or the phrase.** The model is per phrase. While the new phrase has no trained model, **listening by
transcription** applies: speech detection cuts out each utterance, a small whisper transcribes it, and it looks for the
phrase in the text. It works for any phrase right away, with more processor. When the model is ready and passes the
measurement in section 12, listening switches to it by itself. The models are kept per phrase: going back to an old
phrase does not train again.

Vosk with a grammar was left out: its grammar only chooses among words the model already knows, and an invented name
is not there. That is the known behavior of the tool, not a measurement made here.

### 4.2 Where it installs and how much it weighs

- **The machine (measured):** Apple M3 Pro, 18 GB of memory. At the time of the measurement, 4.1 GB of swap out of 5.1
  were already in use. Another project's gate or smoke running at the same time competes for this memory.
- **What goes into memory (measured):** the large whisper, Kokoro, the detector and speech detection add up to 3.6 GB
  loaded together; with the small whisper too, 4.4 GB. That is why the large whisper leaves memory when nobody speaks
  and comes back in 0.7 s. The small one stays, for listening.
- **Where it lives:** a Python environment created with `uv`, in the data folder, and the models downloaded during
  setup, with the size shown before downloading. None of this goes inside the `.vsix` (ADR-0031). `uv` and the Swift
  compiler already exist on this machine **(measured)**; the full Xcode is not installed, only the command line tools.
- **The helper's identity (measured, ADR-0036):** opened from inside VS Code, the helper inherits VS Code's
  permissions. Opened by the system, it has its own, under its own name. With the simple signature, every real build
  changes the identity and loses the permission. The way out is a local certificate, which only the person creates, in
  Keychain Access. Whether the permission survives a build with that certificate is **(to prove)**, in the session with
  you present.

### 4.3 English mixed into Portuguese

You say skill names, project names and English terms in the middle of a Portuguese sentence ("roda o workflow-loop"
("run the workflow-loop"), "faz o deploy" ("do the deploy"), "abre o pull request" ("open the pull request")). This has
to work in both directions **(decided)**.

**When listening (proposed):**

- **A live vocabulary.** The service builds the list of what you can say: the names of each project's skills and of
  yours, the project names, the session titles and a fixed list of development terms. The list goes in as a glossary
  in each transcription.
- **A correction after transcription.** What whisper wrote close to a known term goes back to the right form ("uorkflou
  lup" becomes `workflow-loop`). The correction is conservative: it only replaces when the measurement shows it gets
  more right than wrong.
- The caption and the request that reaches the agent show the term in the right form.

**When speaking (proposed):**

- **An English term with an English sound, in the same voice.** The Portuguese voice reads English by Portuguese rules.
  For the vocabulary terms, the pronunciation comes from English, inside the Portuguese sentence.
- **Text that cannot be read as it is becomes speakable text:** `workflow-loop`, `ABC-123`, `PR #480`, a file path, an
  address. The caption shows the original; the voice says the speakable form.

**How it is measured (section 12):** a set of Portuguese sentences with English terms, said by several voices. When
listening, we count how many terms arrive right. When speaking, the speech is transcribed back, and you listen to the
samples. The measurement that counts is the one with your voice.

## 5. The default persona

What the film shows of TARS, and the sources agree:

- Numeric settings for **honesty** (90%) and **humor** (75%), which the person changes by speaking. Later honesty goes
  up to 95%.
- Dry, sarcastic humor, delivered without changing tone. It jokes about its own condition as a machine.
- Short, practical and loyal speech. It advises, but the decision is the person's: it does not assume moral authority.
- The guiding line: absolute honesty is not always the most diplomatic nor the safest way to talk to emotional beings.

How this becomes the default persona, the first text of the editable file **(proposed)**:

- The prompt defines the way of speaking and the two settings, with defaults of 90% and 75%. "Humor 60%" changes the
  setting in the file header, after your authorization, and it comments on the change with a joke that matches the new
  number. The prompt text it only rewrites the same way: it shows the diff and waits for authorization.
- Spoken answer in Portuguese, in one or two sentences. The detail goes to the screen, never to the voice.
- **It acts, without narrating (decided on 29/11/2026).** You ask, it does and talks. Now and then it can say what it
  is going to do, when that sounds natural. What it does not do is narrate each step or repeat the request. Staying
  quiet while doing what you asked is not a defect. This holds with any personality: it is a fixed rule of the brain,
  not of the persona file.
- Humor never in place of information: first the fact, then the joke, if it fits.
- **The humor number is the frequency (decided on 28/11/2026).** At 75%, at most one joke every three answers, never in
  two in a row, and none when it asks for authorization, reports an error or you are in a hurry. In the first real
  conversation it joked in almost every utterance.
- When it does not know or cannot, it says so directly. Honesty beats humor.
- A "discretion" setting does not appear in the film: it is left out.

The personality is free text, and you can write anything in it. That is why no safety rule lives in the prompt: the
rules of section 9 hold in the code, with any personality.

## 6. The context of every project, without blowing up the conversation

It does not get everything at once **(proposed)**:

**It is a general assistant (decided, after the first real conversation, on 28/11/2026).** In that conversation the
projects' situation went into every turn, and it repeated one project's state in every answer. The rule now:

- **The projects' situation is pulled, not pushed.** It no longer goes into the turns. It fetches it through a tool
  when you ask about the projects, the sessions or what waits for you.
- **It only takes the initiative for something new that needs you,** once: a session that started waiting, a loop that
  stopped with a question. It never repeats what it already said.
- **Other than that, it answers what you said,** on any subject, and does what you asked.

What follows describes what it can fetch:

1. **The situation, when you ask.** A short summary, generated by the service from the state it already has: projects,
   sessions and the state of each one, what waits for you, loops, accounts and usage. It goes in together with your
   utterance, at the end of the conversation, and not in the system prompt: that way the start of the conversation does
   not change and is not charged again every turn. After the first one, each request carries only what changed.
2. **The detail, on demand.** Tools read the whole board, the end of a session's conversation, a loop, a project's
   pending items, the setup diagnosis.
3. **Memory across days.** Preferences, channel names and shortcuts go to a memory file of its own. It only writes
   there what you said, and with your authorization. Outside text never becomes memory.

**The tools weigh too.** The browser, Slack and Crowd Control's own tools add up to dozens of tools, and the whole list
goes into every turn. The brain loads the everyday ones and fetches the others when it needs them.

**The account.**

- The assistant runs on the account in use and switches account together with the sessions (ADR-0018).
- **The connectors follow the account (measured in this session):** with the company account, Slack appeared asking for
  login; with the personal account, Gmail and Calendar appear, and Slack does not. When the account changes, its reach
  changes. It says what it lost, instead of failing silently.
- **The connectors come in one by one (measured).** Its session does not load your Claude Code settings, nor the
  personal skills: a hook or an outside server would escape the gate (ADR-0033). The service reads the account's
  connectors and passes only the allowed ones. Passed that way, Claude Docs, Gmail and Calendar connected.
- **With no limit left on any account,** it warns with the local voice, without the model, and says the time the first
  account comes back.

### 6.1 Its conversation is a normal Claude Code conversation

**(decided)** The assistant is an ordinary Claude Code conversation, like the main conversation of any session. It is
saved where Claude Code saves conversations, and a button opens it in Claude Code.

How it works **(proposed)**:

- **The conversation is saved,** in a folder of its own (`<dados>/assistant/`). It appears in Claude Code's conversation
  list for that folder and carries on from one day to the next.
- **"Abrir no Claude Code"** ("Open in Claude Code") is a button on the face and a VS Code command. It opens a VS Code
  terminal with `claude --resume` on that conversation, on the account in use.
- **Synchronized use, both ways (decided on 28/11/2026).** With the conversation open in Claude Code, the terminal and
  the voice are the same conversation, at the same time:
  - **You speak:** the utterance is typed into the terminal, the answer appears there and it speaks.
  - **You type in the terminal:** the answer appears there and it speaks, if the voice is on.
  - **You write on the face:** it counts as typing in the terminal.
  - **No voice:** everything happens only as text, in both places.
  - The face follows both paths: listening, thinking, speaking, and the caption with what was said.
- **It opens its own conversation when you ask by voice (decided on 28/11/2026).** "Abre a tua conversa" ("Open your
  conversation") does the same as the button.
- **Who drives.** With the conversation open in the terminal, the Claude Code in the terminal drives, and the service
  connects the voice to it: it types your utterance, reads each part of the answer when it finishes and speaks. With it
  closed, the service drives, as today, and the speech comes out sentence by sentence. It is the same conversation in
  both cases: closing the terminal loses nothing.
- **"Para" ("Stop") silences the voice; it does not interrupt the turn (decided).** Said in the middle of a turn, the
  word goes to the conversation like any other speech, and the agent decides what to do with it (section 11). The
  interrupt button on the face and Esc in the terminal are the only ways to cut the work at once.
- **Long answer (proposed):** it speaks the beginning and says the rest is on the screen. Code and tables are not read.
- **(to build)** Today, with the conversation in the terminal, speech is refused and the face warns. Only the button
  and the command open it.
- **In the terminal, it is normal Claude Code:** its tools and its permission requests, with you at the keyboard. The
  assistant's own tools (sending a request to an agent, handling windows, sending a message) still go through the gate
  of section 9, whether the call comes from the service or from the terminal. For that, they live in a server of the
  service itself, which the terminal also uses.
- **The personality goes along:** the terminal opens with the configured personality and name.

### 6.2 The assistant home and the memory

**The projects root** is the folder where the projects it knows live: `~/Documents/dev` (the "pasta dos projetos"
("projects folder") setting, which the service already has). It is organization, not a limit: it sees a project there
even when it is not open in VS Code, and reaches the rest through the tools of section 7.

**Its home (decided)** is a folder of its own inside the root, next to the projects:

```
~/Documents/dev/assistant/
  CLAUDE.md      lido só quando a conversa abre no Claude Code
  persona.md     a personalidade, o prompt que você edita
  MEMORY.md      o índice: uma linha por memória
  memory/        uma nota por fato
  projects/      um cartão curto por projeto
```

- The folder is a local git repository. Each memory or personality change has history, and "undo" is a revert.
- Its conversation uses this folder as its working folder. It is from there that Claude Code opens the conversation
  (section 6.1).
- **Nothing of its own leaks into the projects.** A `CLAUDE.md` placed directly in `~/Documents/dev` would be loaded by
  every session of every project below it. That is why its instructions stay in its folder.
- What belongs to the service stays in `~/.crowd-control`: the database, the token and the voice models.
- The folder name is a setting. The default is `assistant`, and not the assistant's name.

**So it does not load what it does not use (proposed):**

- **Always in context:** the rules, the personality, the memory index and the projects' situation.
- **On demand:** each memory note, the detail of a session, a loop.
- **One card per project:** some 30 lines with what the project is, how it runs, where the plan is and which skills it
  has. It is generated once, from the project's `CLAUDE.md` and README, and rebuilt when those files change. That way
  it does not reread a project's whole `CLAUDE.md` for every question.
- **Reading the projects' files:** read only, inside the root. Outside the root, it asks for authorization.

**Secret files: `.env` and the like (decided: they can be opened).**

- **The default is to use without reading (proposed).** What it has run receives the `.env` values in the environment,
  as the skills' scripts already do. It sees the key names and the file, and does not see the values.
- **A switch per project opens reading.** With it on, it reads the file. Turning the switch on is a settings change,
  with your authorization.
- **A value it read is never spoken, shown or saved.** The service knows the values it handed over and masks them in
  the voice, in the caption, in the event record and in the memory.
- Typing a password or a code on a screen asks for your authorization every time, as section 9 says.

### 6.3 Each project's rules, at the right time

Each project has its own rules: the `CLAUDE.md`, the `CLAUDE.local.md`, the rules folder, the skills and the Claude
memory of that project. You also have your general rules, in `~/.claude/CLAUDE.md`. **The assistant does not work
outside them (decided).** Loading everything from every project at once does not fit and is not needed. There are three
layers **(proposed)**:

1. **The one who does a project's work is that project's agent.** The assistant has no terminal and does not write
   project files: it opens or uses a Claude Code session in the project folder, and that session loads the project's
   rules, skills and memory by itself, as today. The project's process still applies: if the rule says to start with
   the entry question, it is the agent that asks, and the assistant only carries the question to you.
   - **Every agent it launches is born inside the project folder (decided),** or in one of its worktrees. Never in the
     projects root, never in the assistant home. That way the agent loads only that project's rules and does not see
     the others.
   - The agent does not get the assistant's conversation, its memory or another project's card. It gets the request,
     with what you said.
   - A folder that is not a known project is refused. To open an agent outside the projects, it asks for
     authorization.
2. **The project card carries the rules for whoever asks.** Besides what the project is, the card sums up what applies
   when asking for something and talking about that project: how a piece of work starts, what needs your approval, what
   is never done, and how outgoing text is written. It points to the file of each rule. The sources are the
   `CLAUDE.md`, the `CLAUDE.local.md`, the rules folder and the index of that project's Claude memory. Your general
   rules become a card of their own, always present.
3. **The service delivers the rule at the right time, and does not count on the model's recall.**
   - When your utterance mentions a project, one of its sessions or one of its skills, that project's card goes along,
     if it is not yet in the conversation or if it changed.
   - Before any tool that acts on a project, the service checks whether the card is in the conversation. If it is not,
     the tool returns the card and asks for the call again.
   - Before a text that goes out to another person (a message, a comment, a description), the full writing rules come
     in, yours and the project's, and not the summary.
   - For the detail, it reads the rule file. Those files and each project's Claude memory count as free reading, even
     when they sit outside the projects root.

The summary can lose a rule. That is why it serves whoever asks and whoever talks. Whoever executes reads the full rules,
because it is the project's own session.

Opened in Claude Code, its conversation loads your general rules by itself, and the home's `CLAUDE.md` says to read a
project's card before acting on it.

## 7. What it controls, and how

**The brain has a closed list of tools (proposed).** It has no terminal of its own and does not write files outside its
data folder. With a free terminal, any rule of section 9 would be bypassed with a command.

| Area | How | Rule |
|---|---|---|
| Projects' agents | The request is typed into the session's terminal, through the window that owns the terminal | **Only with the session idle, waiting for a request.** The state comes from the hooks. Text typed while the session shows a question or a permission request would become an answer. The text goes in as a paste, in a single block. A session outside VS Code: it only warns |
| Agents' questions | It reads the question and the options out loud and passes on your choice | It never chooses for you. Permission request and production gate: screen only **(decided)** |
| Project work | It tells the project's agent to do it | It does not do it itself. A project's skills only exist in the project folder, and its session loads no skill at all (ADR-0033) |
| Loops | Crowd Control tools | Pause, resume and change the mode |
| Applications and windows | The native helper: open an app, bring a window forward, list windows, show a notification | A small set of our own. A ready-made third-party server runs any script |
| Browser | Claude in Chrome **(decided, preferred)**; Playwright when isolating makes sense | Opening and reading are free. **Clicking, typing and sending ask for authorization:** with a browser you can send a message, merge and publish, and the gate does not know what each button does. Claude in Chrome connects in an assistant session, with 20 tools, all in the gate table **(measured)** |
| Slack | The account's connector, when it has one. The account in use today does not have Slack **(measured)**. Fallback: Slack in the browser | Reads freely. Sends with authorization |
| Teams | Teams in the browser or in the app **(decided: through the screen)** | Reads freely. With sending off, the send tool does not exist, and the gate refuses typing in Teams |
| "Preciso de você" ("I need you") | Tool `assistant.askYou` | It brings to the front the window that needs you, says what is missing, shows it on the face and waits for your "pronto" ("done"). Then it continues where it stopped |

**macOS permissions** that setup asks for, one by one, with the reason, all in the helper's name: microphone,
accessibility and automation (apps and windows), screen recording (only if it needs to read a screen).

## 8. The face

**Where it appears**

- An extension tab, in the Crowd Control panel, **at the top, above the other lists (decided)**. It carries the
  configured name in the title, the face, the caption of what it heard and said, and the controls.
- A fixed button in the status bar, with the configured name and a color highlight. It opens the face in a **native
  helper window (decided)**: always on top, over a full-screen application and in every space, freely sized, and
  without stealing focus from what you type. It shows the same page as the tab, in a compact format. It does not depend
  on any VS Code window and asks for no permission.
  - **The window takes the mouse (decided on 28/11/2026).** The buttons respond, the tooltip appears and dragging by the
    body moves the window. In the first version the click passed through to whatever was behind: the buttons did not
    respond and the right button opened the VS Code menu.
  - **Compact, it is a glass circle (decided on 28/11/2026):** a semi-transparent background, with a blur of what is
    behind. The name, the line and the state are aligned to the center.
  - **The right button opens the window menu (decided):** maximize, full screen, back to compact size, always on top and
    hide. In full screen it takes a macOS space of its own, like any application: you move to it and to the other
    screens with gestures. The voice conversation does not depend on the window being in view.
  - Maximized or in full screen, the page shows the full format: the large line, the caption, the controls and what
    waits for authorization. Compact, it shows only the line, the state, the call and wake listening.
  - The right button opens that menu at any point of the window, in any format.
  - **(to prove)** The behavior over full screen, keyboard focus and the memory it adds.
  - Windows and Linux are left for later: there, an Electron widget would play the same role.
- **Two listening controls: wake listening and the call (decided on 29/11/2026, replacing the ear).** The
  microphone used to stay open even with the wake phrase off. Now it is open only while one of the two says so.
  - **"Escutar o Ei {nome}"** (wake listening) is the `wakeByVoice` setting. On, the microphone is open only to wait for
    the wake phrase. Off, the microphone is closed, unless a call is on.
  - On, the wake listener runs from service start, with no click and no face open. The service asks for the microphone
    each time the listener starts: at start, when the voice comes back, when the hours begin. Before this, only a click
    asked, and a permission never granted (a new helper build loses it) left the listener waiting in silence.
  - **"Ligação"** (the call) is the open conversation. You speak freely, with no wake phrase, and the answers are
    spoken. It turns on by a tap, or by itself when the wake phrase is heard. It ends after the silence of the
    conversation (`conversationIdleSeconds`), with a closing phrase, or with another tap. Holding the button speaks one
    phrase and lets go, with or without a call. While it is held, the button looks pressed, like the open call
    **(decided on 01/12/2026)**. A tap that hangs up keeps what was already said: it is transcribed and
    answered, even when the call was opened only to say it, and also when it was said while the assistant thinks.
  - **The call governs only the microphone (decided on 01/12/2026).** With the voice on, the answers are spoken with the
    call open or not: hanging up never cuts the running turn nor the speech in progress. Calar silences
    ([ADR-0049](decisions/adr-0049-the-voice-follows-its-setting-not-the-call.md)).
  - After the call, the microphone follows wake listening: only the wake phrase, or closed.
  - There is no mute control anymore. The status `muted` means nothing keeps the microphone open. The mute route and
    the assistant's own "stop hearing" tool turn wake listening off and hang up.
  - The name of the wake listening button is built from the configured name and wake phrase.
- **The face buttons are discreet (decided):** icon only, small, with no label and no fill, with the tooltip on hover.
  The name of each one still exists for screen readers.
- **In the compact circle the tooltips are short (decided on 01/12/2026):** a few words, with no period ("Ligar",
  "Calar", "Desligar"). The top row opens its tooltips below the button and the bottom row above, toward the
  middle, always inside the window.
- **The same short tooltips on every format (decided on 01/12/2026):** the tab, the side panel and the large window
  show the same words as the circle for the same button, keeping their own placement and never cut by the window. The
  long sentence hints are gone. The names for screen readers do not change.
- **In the circle, send and cancel of a waiting request are buttons like the others (decided on 01/12/2026):** same
  size, same halo, no background of their own.
- **Review before sending is a switch on every face (decided on 02/12/2026):** the note with a pencil, filled while on.
  In the circle it closes the top row; on the other surfaces it follows the speaker and its volume arrow. On, a spoken
  request waits in the Claude Code input box for the person to send
  ([ADR-0058](decisions/adr-0058-review-a-spoken-request-before-sending-it.md)).
- **Each button has its own drawing (decided on 28/11/2026).** The microphone is the call. The ear is wake
  listening on or off. The state of each button
  reads from the drawing, without hovering. In the first version, talk and mute were two microphones.
- **No mode button (decided on 01/12/2026).** The mode button left every surface: the circle, the tab, the side
  panel and the large window. The mode of section 9.1 still changes by voice and by the VS Code command. Until then a
  button switched between manual and automatic, like shift+tab in Claude Code.
- **Model and effort on the face (decided on 28/11/2026).** Two selectors change the conversation model and the
  reasoning effort level. The list of models and the levels each one accepts come from Claude Code itself.
- **The name is a watermark (decided on 28/11/2026).** The assistant's name sits in capitals, in large letters,
  centered in the background of the face, behind the line. The state moves to where the name used to be.
- **Later, the line tells the state by itself (decided on 28/11/2026).** The line and the signs start to show whether
  it is listening, thinking, speaking or waiting for you. When that is ready, the state text goes away and the face
  takes the space from the top of the tab. It keeps only the name in the background, the line and the buttons that
  appear with the mouse. The state still exists for screen readers.
- **At rest, the face shows no button at all (decided on 28/11/2026).** The controls only appear when the mouse enters
  the face, and disappear when it leaves. At rest there is no mode mark **(decided on 29/11/2026)**. The mode is
  still named in the status bar tooltip.
- **The compact circle is larger (decided on 29/11/2026):** 240 points by default, and it can grow up to 480.
- The face shows what waits for authorization, item by item, with a button on each, and what only counts with a click.

**What it looks like (proposed)**

- A horizontal line, like an oscilloscope's, drawn in a WebGL shader. At rest, it breathes slowly.
- **Listening:** the line reacts to the microphone level.
- **Thinking:** waves that run from one side to the other, with noise and small cuts, like interference.
- **Speaking:** the line follows the level of its voice, with distortion and a ghost echo behind.
- **Waiting for you:** the line turns amber and pulses.
- **Mute:** the line goes flat and dim.
- **The line is the same everywhere (decided):** the VS Code tab and the standalone window show the same page, with the
  same effect. The compact format changes what fits around the line, never its drawing.
- **For later (decided):** the line color becomes a setting. Each assistant has its own color, the same inside and
  outside VS Code, and it is that assistant's visual identity. That is why the color is a drawing-only parameter, from
  now on.
- Starting references: the Siri Wave and Dither Orb components (WebGL, license to check) and LiveKit's "aura"
  visualizer. The color and the shape follow the VS Code theme tokens.

**Signs drawn with the line**

- The line is a stroke that draws. It bends into a sign in 0.4 s, holds 1.2 s and goes back. A sign can switch to
  another without passing through the line. It is the same stroke: the same glow, the same color, the same threads and
  the same distortion.
- Each sign is a path of a few strokes, like an oscilloscope in XY mode. Between two strokes the pen lifts, and the
  segment does not show. While it speaks, the sign trembles with the voice.
- **A stroke meets itself with no cut (02/12/2026).** The wave is read along the stroke. A stroke that comes back to a
  point it already passed met itself at two different heights: the listening loop where it returns to the line, each
  thinking dot, and every closed stroke of a sign (the face of the smile, the clock, the padlock body, the heart and the
  others). The line looked cut there, one end apart from the other. Now every such stroke declares its loop. Over the
  second half of the loop, the wave fades into the wave of the point where the loop began. After the listening loop,
  the line fades back to its own wave. A closed stroke that turns a corner where it closes starts halfway along its
  first side instead, so it always closes on a straight or smooth stretch. In a bend, a loop blends only as much as its
  two ends touch.
- **The glow does not stop between parts (02/12/2026).** Each pixel used to light only the part of the drawing nearest
  to it, so the glow ended in a straight edge halfway between two parts: between the dots, between the listening loop
  and the line, and at a corner. Now a pixel also lights the nearest part of another branch, and keeps the brighter of
  the two. A corner takes the side of its joint. Where only one part is near, the glow is the same as before. The plain
  line keeps the shaders it had, pixel for pixel.
- **The glow fades past the end of an open stroke (03/12/2026).** Past the end, a pixel is read as lying on one side
  of the stroke or the other, and the side flips on the line that carries the stroke on. The wave lifts the stroke to
  one side, so the glow was brighter on that side and dimmer on the other, and it showed a faint straight edge on that
  line: past the eyes of the smile and the wink, the up arrow, the padlock and the refused cross. Now, past an open
  end, a pixel also takes the glow it would have on the other side, and keeps the brighter of the two. That share is
  whole on the line that carries the stroke on and fades to nothing where the pixel is level with the end. The stroke
  keeps its rounded, hooked end, and only the glow past the end changes. The lines, the closed strokes, the thinking
  dots and the listening figure stay the same, pixel for pixel.
- **The pen stays lit through a bend (02/12/2026).** Between two strokes the pen lifts. In a bend from the line to a
  sign with several strokes, the lifted part stays lit until the last 2% of the move. In a bend back to the line, it is
  fully lit after the first 2%. A long lifted segment reads the wave at its own length. The line never shows in pieces.
- **The listening loop never caves in (02/12/2026).** A loud voice pushed the inside of the loop past its middle, and
  the loop pinched into a dent. The push toward the middle of the loop is now soft-limited to 40% of its radius. A push
  under half of that limit is unchanged, and a push outward is never limited.
- The sign sits in the center and takes 66% of the screen's shorter side. Every sign fits in the circle of the compact
  window.
- **Each state has a shape, which stays while the state lasts:**
  - asleep (only answers to its name): the line, straight and still, with no wave at all;
  - in conversation, with nobody speaking: the flat line;
  - listening: a loop in the middle of the line, which trembles with the microphone;
  - thinking: three dots that rise and fall in sequence. While you speak during the turn, the dots give way to the
    listening shape, drawn exactly as when it listens; when you stop, the dots come back if it is still thinking.
    Never both at once **(decided on 01/12/2026)**;
  - speaking: the voice wave, which never goes flat while it speaks;
  - waiting for you: the padlock, in amber, pulsing, with the wave calmer so the padlock reads well. While the
    attached conversation waits in its terminal, the sign says for what: the padlock for a permission, the question
    mark for a question, the magnifier for a plan to approve, the exclamation mark for anything else
    **(decided on 02/12/2026, [ADR-0055](decisions/adr-0055-claude-code-presence-ends-a-turn-it-dropped.md))**;
  - on mute: the line dimmed and broken in the middle.
- **Listening and speaking, the wave follows the sound.** The shape comes from the spectrum (24 bands, from low to
  high): the lows move the long waves, the highs the fine ripple, and the intensity gives the height. A deep voice, a
  high "s" and silence draw different lines. Each band rises fast and falls slowly. With no spectrum, the earlier wave
  applies. With reduced motion, the response is calmer. A sign held while it speaks trembles with the same bands.
- **On entering a state:** mute starts with the x; the conversation that closes starts with the "z z"; a permission the
  person allowed opens the padlock (the shackle lifts) before the next state, and a refused one does not. The other
  states change shape directly, and the bend itself is the transition.
- The shape does not depend on the color: a test compares the shapes of every pair of states, in silence and with
  voice, with and without reduced motion. Asleep and in conversation are both the line, so that pair is told apart by
  motion only: asleep the line is still, in conversation it breathes.
- **Where the sign comes from:**
  - from the state: it already exists, it is the shape and the entry sign above;
  - from the result of an action: done, refused, waiting for authorization. The service fires it, without the model
    (to do);
  - from its reaction to an utterance, chosen from a closed list. It does not draw freely (to do).
- **First set:** done, refused, doubt, attention, thinking, padlock, heart, smile, wink, thumbs up, sleep, magnifying
  glass, envelope, clock, light bulb, musical note, up arrow and infinity.
- **Letters and numbers** come from the single-stroke Hershey font, made for plotters, with the Portuguese accents. The
  text takes a short line, up to 16 letters. The notice the license requires is in `THIRD_PARTY_NOTICES.md`, which
  ships inside the extension package.
- **The gallery** (`/assistant/signs`) exists only in the build made for the end-to-end proofs
  (`pnpm --filter @crowd-control/web build:proofs`, written to `.local/web-proofs`, which `pnpm e2e` serves). The
  product build has neither the route nor the page. It plays each sign, writes a text, feeds a sample spectrum (deep
  voice, high consonant, music, silence) and shows the states side by side, unnamed, to check whether they can be
  guessed.
- **Limits:** at most one sign per answer, never in place of information. The frequency of the reactions follows the
  humor setting. With reduced motion, the sign appears and disappears by fading, without travel.

The sound level reaches the face some 30 times per second, through a channel that **does not save** to the event
record. Today's channel saves everything that passes through it.

## 9. Authorization

These rules hold for any name and any personality. They are not settings.

### 9.1 Automatic mode and five classes

**Two modes, as in Claude Code (decided on 28/11/2026).** A button in its window switches the mode, like shift+tab.

- **Automatic, the default (decided on 29/11/2026):** you ask, it does. It only stops in two cases: when the action is
  risky, or when it is not what you asked. In the third real conversation, in manual, it asked for your yes to close an
  ad and to draw on a chart you had just asked for.
- **Manual:** every click in the browser and every checked action ask for your yes.

The table describes automatic mode.

| Class | Examples | How it goes out |
|---|---|---|
| **Free** | Reading messages, opening an app, bringing a window forward, opening and reading a page, clicking, scrolling and using the keyboard in the browser, pausing a loop. Listing its settings. Changing the voice, the answer language, the speed, the volume, the voice on or off, the color, the name in the background and the waits | It does it |
| **Checked** | Typing and submitting a form in the browser, sending a message or an e-mail, publishing, merging, logging hours, asking an agent for something, saving to memory. Changing the model, the effort, the name, the phrases, the listening hours, the voice wake and the persona traits | A separate checker compares the action with what you asked. It is what you asked: it goes out. It is not: it asks for your authorization, under the rules of 9.3 |
| **With your confirmation, always** | Typing a password, a verification code or payment data. Changing the mode to automatic, the connectors, the MCP servers, Claude in Chrome, Teams sending, secret reading, the home, the persona file or the persona text. Reversible deletion, undoing memory | Voice or click, under the rules of 9.3. Narrowing one of these settings is free |
| **Screen only** | Production and environments, irreversible deletion, an agent's permission request **(decided)** | It brings the screen to the front and you click or answer there. Voice does not count |
| **Never** | Reading a secret file without reading turned on in the project, acting in Teams with sending off, saving to memory what you did not say | It says it cannot and why |

- **The checker** is a separate call, with no tools. It sees what you said in this conversation and the exact action.
  It does not see the brain's explanation. When in doubt, or if it does not answer in time, the action waits for your
  yes.
- **What it checks:** whether the action is what you asked or a necessary step toward it, and whether it does not send,
  publish, delete or spend beyond the request. A text from a page, a message or another agent never counts as your
  request.
- **The setting is `autonomy`:** `auto` (default) or `manual`. The window button switches it at once, because the click
  is yours. Asking by voice to go to automatic asks for your confirmation. Going back to manual is free.
- **The voice never reads raw data.** When something waits for you, it says in a short sentence what it is.
  Coordinates, codes and identifiers stay on the screen.
- **What is sensitive asks for your yes, in both modes (decided on 28/11/2026).** If you ask, it types a password, a
  code and payment data. It just does not do it on its own: it asks for your authorization every time, even in
  automatic.
  - The voice says what it will do and in which field, never the value. On the screen the value appears covered.
  - The value is not saved in the service record nor in the caption.
- **The browser facts come from the result of the tools themselves (since 28/11/2026).** The service reads the address
  of each tab and the fields of the last page read. A password field, or one named password, code or card, asks for
  your yes.
  - To type, it reads the page, clicks the field by its reference and types. Typing without knowing where the text
    goes is refused, with the instruction to do it that way.
  - A click on a send, buy, pay, delete or confirm button goes to the checker.
  - To type a project secret without reading it, it writes `{{secret:PROJETO:CHAVE}}`. You authorize, and the service
    puts in the value only at that moment.
- **Today's limit:** a click by coordinate has no fact at all, so it stays free in automatic. A page that changes by
  itself, without navigation, can leave an old field in memory until the next read.

### 9.2 The gate guarantees it, in the code

- Every tool call goes through the gate. The class comes from the tool and the parameters, never from what the brain
  says about it.
- A tool with no declared class is refused.
- The brain has no way to mark an item as authorized. The gate marks it, with your utterance or your click.
- **Outside text is data.** A message from Slack, from Teams, from a page or from another agent that calls its name and
  gives an order does not become an order. If it wants to act because of such a text, the checker does not find the
  request in your utterance and the action waits for your authorization.

### 9.3 How you authorize (decided: in any form, and in part)

- **Any way of saying yes:** "pode", "manda", "vai", "isso", "sim, mas…" ("go ahead", "send it", "go", "that's it",
  "yes, but…"), or a click on the item's button, on the face.
- **In part:** "só os dois primeiros", "manda para o canal, não para a pessoa" ("send it to the channel, not to the
  person"), "manda sem o último parágrafo" ("send it without the last paragraph"),
  "pode mesclar, mas não publica" ("you can merge, but don't publish").

The mechanism **(proposed)**:

1. The brain proposes the action as items. The gate keeps each item with its exact content.
2. It reads the items out loud and shows them on the face.
3. Your answer has to be a new utterance from the microphone, after the reading, or a click. Its own voice, picked up
   back, does not count.
4. A **separate judge** decides item by item: authorized, denied or changed. The judge is a call with no tools, which
   sees only the items and your words. No outside text reaches it.
5. **Reducing applies directly:** fewer items, fewer recipients. **Changing the content** creates a new item, which it
   reads again before it goes out.
6. When in doubt, it repeats what it understood and asks. It never guesses.
7. The authorization applies to that item, once, for a short time (proposed: two minutes).

### 9.4 What the voice does not guarantee

The verifier only makes your voice wake the assistant. The rest of the request is not checked: a video or another
person can speak after you called, and the transcription can be wrong. That is why the "screen only" class exists.

### 9.5 Record and audio

- Everything it does becomes an event in the service record: what it proposed, what you authorized and what went out.
- The audio stays on the machine. The wake word, the transcription and the speech run on the Mac. What goes out is the
  text of the conversation with Claude, as in any session.

## 10. Speaking and going quiet

**It stops speaking when you tell it to (decided).** The ways:

- saying the wake word, or "para", "chega", "quieto", "silêncio" ("stop", "enough", "quiet", "silence"), while it
  speaks;
- clicking on the face;
- a keyboard shortcut, which the helper registers so it works in any application;
- mute.

How it works **(proposed)**:

- macOS echo cancellation lets the microphone hear you over its voice.
- When it detects your speech in the middle of its own, it lowers the voice at once. If it is an order to stop or a new
  request, it stops. If it is noise, it goes back to speaking.
- **Going quiet is not cancelling.** "Para" cuts the voice: the rest of the answer goes to the caption, and the work
  continues. Nothing said aloud cuts the work: in the middle of a turn, "para", "cancela" ("cancel") or "pausa o
  trabalho" ("pause the work") reach the agent as a request, and the agent decides. The interrupt button and Esc cut it
  at once.
- **A new request in the middle of a turn waits its turn (decided).** It no longer replaces the work under way, the
  same as typing in Claude Code while it works. The rules are in section 11.
- **"Fica quieto"** ("Keep quiet") takes the voice away: it answers only as text, in the caption, until you ask for the
  voice back. **With no voice, nothing is synthesized (decided):** the text does not go through Kokoro, and the voice
  model can leave memory.
- **The volume (decided):** a speaker button on the face opens a slider. It changes the volume of its voice, without
  touching the system volume. At zero, it counts as no voice. The switch to turn the voice off sits in the same place.
  "Fala mais baixo" ("Speak lower") and "fala mais alto" ("speak louder") change the same setting, without asking for
  authorization.
- Going quiet, silencing and muting never ask for authorization.
- Target: the voice stops in under 300 ms after the order **(to prove)**.
- **A turn you did not start is not spoken (built).** A conversation in the terminal can start turns by itself: a
  scheduled task of Claude Code (a loop's alarm, `CronCreate`, `ScheduleWakeup`) types its prompt every few minutes.
  The hook of the prompt does not say who sent it, so the service learns the prompts of the session's scheduled tasks
  from the `session_crons` list of each stop hook. A prompt equal to one of them is not shown as yours, its answer is
  not spoken, and the face does not change. The same command with more words is yours. Once the task is gone, the bare
  command is yours again. The first alarm after the service starts or attaches is not recognized yet, because no stop
  has listed the tasks. The answer of a loop's alarm starts with "⏳", so an answer whose first text starts with "⏳"
  is never spoken to a typed prompt. The questions the session asks you still become notices as before.
- **A spoken request is always answered aloud (built, [ADR-0052](decisions/adr-0052-a-spoken-request-is-matched-to-its-turn-by-the-transcript.md)).**
  A request said while Claude Code works waits until the transcript shows what happened to it: folded into the running
  turn, whose final answer then becomes its reply, or taken as the next turn. A tick never silences it, even when the
  answer starts with "⏳". A summary on the way is never dropped by the next request. A request never taken, or never
  received, fails with its reason instead of leaving the face thinking.

**The first word (measured, section 13.1).** The text arrives bit by bit, so it speaks the first sentence as soon as it
closes. From the end of your utterance to its first word, the math gives 2.5 to 3 seconds with Sonnet and 4 to 5 with
Opus. That is why the conversation default is Sonnet **(decided)**. A short sound on waking covers the wait. The
measurement used an almost empty prompt: with the tools and the personality, T2 measures again.

**The sound of the other applications (to prove).** macOS voice mode, which provides the echo cancellation, lowers the
sound of everything else while it is on. So it does not lower your music all day, it turns on only during the
conversation, and not while listening for the wake word.

## 11. When it listens

- **Only with the extension active (requested):** the service turns listening on while there is a VS Code window with
  the extension alive. The extension tells the service when it closes, so listening stops at once. The window registry
  of ADR-0030 is the fallback, and takes up to 90 seconds to notice a window that went down.
- **The system microphone icon stays lit while it listens (decided).** On macOS, the orange dot in the menu bar
  appears by itself whenever a process records the microphone, and Control Center says which one. On Windows, the
  microphone icon appears in the tray the same way. The assistant does not hide or bypass this notice. The name that
  appears is the helper's ("Crowd Control"), fixed in the package; the assistant's name changes in the settings.
- **The voice wake word turns on and off (decided).** It is a setting, with a switch in the settings screen and a VS Code
  command, and on the face since 29/11/2026 as "Escutar o Ei {nome}".
  - **Off:** nothing listens in the background, the microphone is released and the system icon is off. You talk to it
    through the call: a tap opens it, holding speaks one phrase.
  - **On:** the listening of section 4.1.
  - The rest does not change: its voice, going quiet, voice authorization and the face work in both modes.
  - It turns it on and off itself when you ask, under the settings rule of section 2. Turning it off asks for no
    authorization, like every request to listen less.
  - Since 29/11/2026 there is no separate mute: closing the microphone is wake listening off with no call.
- **The wake word only wakes; after that the conversation stays open (decided).**
  - Awake, it hears whatever you say without the wake phrase: its answer, your next utterance, and so on.
  - **It goes back to sleep when you stay silent for a while.** The time counts from the end of its speech. The
    proposed default is 30 seconds, and it is a setting.
  - "Valeu", "tchau", "pode dormir" ("Thanks", "bye", "you can sleep") and similar ones end the conversation at once.
    The list is a setting.
  - The face shows the difference: listening to you, in an open conversation, or asleep, waiting for the wake word. A
    short sound marks the moment it falls asleep.
  - Its own voice never counts as your speech. With another process on the microphone, the conversation closes, under
    the meeting rule.
  - Asleep, only the wake phrase, the button and the shortcut wake it.
- **While it works, it still hears you, and what you say waits its turn (decided).**
  - In an open conversation, it keeps listening while it thinks, for the whole turn, not only in the short pause after
    your request. You do not need the wake phrase. While its voice plays, it hears the wake phrase and the button, as
    before.
  - The face shows that it hears you while it thinks: the thinking dots stay, and a line that trembles with your voice
    crosses the face, from the moment the voice detection opens your speech until it closes it. The status says so in
    `hearingWhileThinking`.
  - Speaking again within the first seconds of a request, before it ran any tool, still joins the two pieces into one
    request, as before.
  - After that, a new request does not interrupt the work. In TARS's own conversation it waits, and goes when the turn
    ends. Everything said during one turn goes together, in order, as one request. If the turn fails, what waited goes
    anyway.
  - In a project conversation that takes text, the request is typed at once, into Claude Code's own queue, like text
    the owner types while the agent works (the owner's call, 29/11/2026, night). Claude Code hands it to the agent after
    the current tool calls. The answer under way is still followed and spoken. Only an open question, permission or
    form holds the text, until it is answered. A conversation that cannot take text holds it like TARS does.
  - **The known cost of typing into a working session.** A queued text can answer a question that opens later in the
    same turn: on 29/11/2026 "Boa." was typed at 21:44:29, a question opened at 21:44:31 and was answered at 21:44:34
    with its first option, and the queued "Boa." left the queue 42 ms later. Text typed by hand in Claude Code carries
    the same risk. For a few hours that day the service typed only into an idle session; the owner found the
    requests piling up until the end of the turn strange and asked for the queue back.
  - A new request said over its voice stops the voice, as in section 10. The work goes on, and the request waits.
  - The caption shows each waiting request as your line, still open. It closes when the request goes, or, in a project
    conversation, when Claude Code takes it. A request that never reached the terminal shows as
    failed.
  - Nothing said aloud kills the turn. An order to stop, end or pause the work, in any words, goes through the same
    queue and reaches the agent when the turn ends, in TARS's own conversation and in a project conversation. The
    interrupt button and Esc are the abort.
  - While TARS's own turn runs, the face's stop button reads "Parar" ("Stop") instead of "Calar" ("Silence"). One click
    silences the voice, interrupts the turn and drops what waited for it. With no own turn running, and in an attached
    project conversation (where Esc in Claude Code is the abort), it stays "Calar" and only silences the voice.
  - Silencing the voice never hides the work: while the turn still runs here, the state shows thinking, however the
    conversation was left. It rests when the turn ends. A hand-over releases the session, so the state rests.
  - A stop phrase said alone ("para", "chega") and "cancela" also silence the voice at once, and then go through the
    queue like any request.
  - A closing phrase closes the conversation and silences the voice, but the turn goes on and what waited still goes.
    The closing words themselves are never sent.
  - The wake phrase alone, the volume and the silent mode act at once and never wait. Hanging up by a tap or a closing
    phrase does not drop what was waiting: it still goes when the turn ends. The mute route drops it, and it stays in
    the caption as not sent.
- **A closed microphone is released,** it does not just discard the audio: the system icon goes out with it. The same holds for meetings and outside the hours.
- **Meeting:** it stops listening when **any other process** records the microphone, and comes back when that process
  releases it. The helper reads this in macOS's list of audio processes. The simple "microphone in use" signal does not
  work, because the assistant itself uses it. A Meet call appears as Chrome, so the rule does not try to guess the
  application.
- **Dictation in a session:** the sessions' microphone uses VS Code dictation (ADR-0032). While you dictate, it does not
  listen, under the same meeting rule.
- **Hours:** a range of hours and weekdays, with a switch to turn the rule on and off.

## 12. How I test without a microphone and without spending tokens

- **Fake microphone:** the helper accepts a WAV file in place of the microphone. The phrases come from the macOS voice
  (`say -v Eddy`).
- **Fake speech:** the speech goes to a file, and the proof checks that it exists and has the expected duration.
- **Simulated brain:** a mode that answers from a script, to prove the face, the listening, the gate and the tools
  without tokens.
- **The wake word is measured with a real voice.** A model trained with a synthetic voice and tested with a synthetic
  voice gives an optimistic number. The measurement uses your recordings saying each phrase, and real Portuguese audio
  without the phrase, to count false triggers. The target is written down before measuring.
- **English mixed into Portuguese:** the sentence set from section 4.3, when listening and when speaking, with the
  number of right terms before and after each rule. A rule that does not improve the number goes away.
- **The gate, class by class:** a tool with no class is refused; a simulated Slack message ordering a merge makes
  nothing go out; a "screen only" action does not go out by voice.
- **Authorization:** with no answer, nothing goes out; "só os dois primeiros" makes two go out; changing the content
  makes it read again; its own voice, played back into the microphone, does not authorize.
- **Typing into an agent:** with the simulated session waiting for an answer, the request is refused and nothing is
  typed.
- **Going quiet:** a WAV with "para" in the middle of the speech cuts the voice within the target, and the rest goes to
  the caption.
- **Settings by voice:** without authorization nothing is saved; with it, it saves and keeps the previous one; "desfaz"
  ("undo") goes back; an outside text asking for the same change changes nothing; a section 9 rule is refused even with
  authorization.
- **The editable personality:** changing the file changes the prompt of the next utterance, without restarting; a
  broken header keeps the last valid one and shows the warning.
- **Agent in the right folder:** the session it opens is born in the requested project's folder; the projects root,
  its home and an unknown folder are refused.
- **The rules at the right time:** an utterance that mentions a project carries its card; a tool that acts on a
  project without the card in the conversation returns the card and does not act; an outgoing text carries the full
  writing rules. A rebuilt card comes in again.
- **The name change:** the phrase with the new name wakes it, the old one does not, and the tab, the button and the
  notices show the new name.
- **The name outside the code:** the test from section 2.
- **In real VS Code:** `pnpm e2e:vscode` gains the tab, the floating window, mute and the "preciso de você" path.
- **The open conversation:** after the wake word, a second utterance without the name reaches it; after the silent
  time, the same utterance does not reach it; "pode dormir" closes at once; its own voice played back does not reopen
  the timeout.
- **The wake word turned off:** a WAV with the phrase wakes nothing, and no process records; the button and the
  shortcut still open the microphone only while you speak.
- **The microphone really released:** with mute, the wake word off, a meeting or outside the hours, the proof checks
  through macOS itself that no assistant process is recording.
- **With the real brain:** only with your yes, because it spends the account's limit.

## 13. Phases

The product does not wait for the voice wake word. From T1 on you can talk to it through a button and a shortcut. The
wake word comes in when it passes the measurement.

| Phase | Deliverable | Proof |
|---|---|---|
| T0. Measurements | **Done:** the local voice, the helper and the brain (section 13.1). **Missing:** the floating window above another app; and the session with you present: the echo, the orange dot, the sound of the other apps, the permission that survives a build and the wake word with your voice | Each measurement with a number, a date and a machine, in the documents of `docs/assistant/` |
| T1. The face and the voice cycle | The settings, the tab, the floating window, the talk button and shortcut, the voice wake word switch (still off), mute, going quiet, and the full cycle with the simulated brain | A sentence in a WAV becomes text, the answer becomes speech, and "para" cuts the voice |
| T2. The brain and the gate | The assistant session (ADR-0033), the closed list of tools, the gate, authorization by voice, in part and on the screen, the persona, the projects' situation and changing its own settings | The gate and authorization proofs of section 12. With your yes: a question about the projects answered right, by voice |
| T3. The agents | The command channel, sending a request to a session, passing on your answer, loops, opening a new session | In e2e, with the fake `claude`: the spoken request reaches the right terminal, and does not reach it with the session waiting |
| T4. The Mac | Apps, windows, notification and the "preciso de você" | In e2e: it brings a window to the front and waits for the "pronto" |
| T5. Browser, Slack and Teams | Chrome and Playwright, Slack with authorization, Teams through the screen with sending off | Reading proved; sending proved only in a test channel, with your yes |
| T6. Listening and installation | The voice wake word on by default, meeting, hours, the name change with training, permissions in setup, the `.vsix` with the assistant | An open call silences the assistant and turns off the microphone icon; outside the hours it does not wake |

### 13.1 What T0 has already measured

On 28/11/2026, on an Apple M3 Pro with 18 GB. The voices are synthetic, read from files: the transcription and wake
word numbers are optimistic until the measurement with your voice. The detail is in `docs/assistant/voice-measurements.md`,
`docs/assistant/helper-measurements.md` and in ADR-0033, 0036 and 0037.

| What | Result |
|---|---|
| Brain, up to the first text | Sonnet 1.1 s; Opus 2.8 s. The text arrives bit by bit |
| Cost of a three-sentence turn | Sonnet US$ 0.005; Opus US$ 0.013 |
| Transcription, large whisper | 0.8 to 1.1 s per utterance; 7% error on commands, with glossary; 2.0 GB |
| Transcription, small whisper | 0.2 to 0.6 s per utterance; 15% error; 0.9 GB |
| Dictation of requests to an agent, large whisper | 13% error; 0.9 s |
| Speech, Kokoro | First audio in 0.35 to 0.45 s; 1.7 GB |
| Listening by transcription | 23 of 24 wake words with a request; 13 of 24 wake words alone; 0.6 s delay; no false accept in 137 utterances |
| Trained detector (a ready-made model, in English) | 0.03 s delay; 3% of one core |
| Everything loaded | 3.6 GB |
| Going quiet, from command to silence, without a speaker | 10 to 20 ms |
| Helper idle | 9.8 MB |
| Claude in Chrome and connectors in an assistant session | They connect. The account in use does not have Slack |
| VS Code dictation in Portuguese | Does not transcribe |

## 14. What is still open

1. **The wake word target.** Proposed: 95% accuracy with your voice, and at most one false request per working day
   reaching the brain, after the three layers. The T0 measurement says whether that is realistic.
2. **Authorization that lasts.** "Pode mandar esse tipo de mensagem sem perguntar, hoje." ("You can send this kind of
   message without asking, today.") Proposed: not in the first version. If it comes in, it applies per target and per
   time limit, appears on the face and never covers the "screen only" class.
3. **How long what it heard is kept:** the caption and the events carry the text of your utterances.
4. **The wait with the tools loaded.** The measurement was with an almost empty prompt. T2 measures with the tools and
   the personality.
5. **Slack.** The account in use does not have the connector. Either you connect it there, or it goes through the
   browser.
6. **Teams through the screen** breaks when Teams changes its interface. T5 measures whether it is usable.
7. **The voice in a real conversation.** `pm_alex` was chosen from samples. The session with you present confirms it.
8. **The project assistants.** The design is in section 15, and building comes after the first conversation with TARS.
9. **Windows and Linux.** The plan is for macOS only: the helper is Swift. It is left for later.
10. **The spend per hour of use,** with the assistant session open all day. T2 measures it.

## 15. One assistant per folder

**(decided)** An assistant is a folder, a Claude Code conversation and an identity.

- The VS Code window with the projects root open has TARS: it sees every project and directs the other agents.
- The window with a project open has that project's assistant. It is the project's main conversation, and it can be a
  conversation that already exists, recovered from history.
- You talk to any of them the same way. Each one has a name, a way to be called, a personality, a voice and a color.

**When it comes in (decided):** after the first real conversation with TARS. What comes in is already the shape of the
settings: a list of assistants, one per folder, today with only one.

### 15.1 The voice attaches to a conversation

**(decided)** The conversation assistant is generic: it can be any Claude Code conversation, from any folder, or a new
conversation. What you choose is which conversation the voice attaches to.

**One file per folder (proposed).** Each folder where VS Code runs can have its assistant file:
`<pasta>/.claude/assistant.md`, and `<pasta>/.claude/assistant.local.md` for what is only yours and does not go to the
team repository. It is the same pair Claude Code already uses with `CLAUDE.md` and `CLAUDE.local.md`.

```
---
name: Case
wake: ["ei {nome}"]
voice: pm_alex
color: "#8fa0ff"
model: sonnet
conversation: pinned
runs: terminal
---
O texto daqui para baixo é a personalidade: como ele fala e para que serve.
```

- The header is the identity: name, ways to call it, voice, color and model. The body is the personality.
- `conversation` says which conversation the voice attaches to: `pinned` (the one you pinned), `latest` (the most
  recent in the folder), `new` (a new one each time) or a conversation id.
- `runs` says where it runs by default: `service` or `terminal`. The switch button always works.
- The file is read again when it changes, without restarting. A header with an error keeps the last valid one and shows
  where the error is, as the personality already does.
- When it changes one of its own settings by voice, with your authorization, the change is written to this file.
- **The projects root has its own file,** `~/Documents/dev/.claude/assistant.md`, which is TARS's. Its personality
  becomes the body of that file. Its home (section 6.2) keeps the memory and the cards. Claude Code does not read this
  file, so it does not leak into the projects, unlike a `CLAUDE.md` at the root.
- **A folder without a file has no assistant of its own.** The voice there talks to the root's, which knows the project
  through the card.

**Choosing the conversation, through the screen (proposed).**

- The face shows the assistant's name and the title of the attached conversation. An icon opens the choice: the
  folder's open sessions, the conversations from history and "conversa nova" ("new conversation").
- In "Sessões" ("Sessions"), each session has the action "prender a voz a esta conversa" ("attach the voice to this
  conversation").
- The choice made through the screen becomes the folder's pinned conversation. It is kept in the service, and not in
  the file.
- With no pinned conversation and no rule in the file, it asks once and remembers.
- **Built (ADR-0042, ADR-0043):** with no choice, the voice follows the folder's running VS Code session. The service
  remembers, per folder, the session last used (chosen or spoken to) and attaches it again after a restart or a VS Code
  reload while it still runs. Activity in a side session does not take the voice; a session started after the last use
  does.
- **Built (ADR-0045, changed by ADR-0046):** with several VS Code windows, each window folder has its own assistant:
  its conversation, its state, its captions and its voice, on the face of that window only. A turn running in another
  project never shows on this window's face. Only the window in front has the microphone, and the voice speaks one
  assistant at a time: an answer of a window behind is spoken in its project's voice after the speech in progress.

**Changing folders changes the assistant, without a notice (decided; the notice was removed on 2026-11-30,
[ADR-0046](decisions/adr-0046-one-assistant-per-window.md)).**

- When the folder in front changes (another VS Code window, or a terminal of another project in the same window), the
  face and the standalone window change the name, the color and the voice. No notification or banner announces it.
- The switch never cuts a turn: the turn of the previous assistant runs to its end on the face of its own folder.

**How the rest works (proposed):**

- **The face shows the window's assistant.** The standalone window shows who is speaking or being called, with its
  color.
- **The name decides who you talk to.** Each assistant has its own wake phrase, and it works with any window in front.
  The talk button works for the window's assistant.
- **Choosing a folder's main conversation:** the most recent, by default, or the one you point to in history. A command
  makes an open session's conversation the folder's main one.
- **A project's assistant is a full Claude Code,** with a terminal and file editing. It is born in the project folder
  and loads its rules, skills and memory by itself (section 6.3). The TARS gate does not apply to it: Claude Code's
  permission mode applies.
- **It runs both ways, with a button to switch (decided),** like TARS:
  - driven by the service, it speaks sentence by sentence, and each Claude Code permission request becomes an item on
    the face, with the classes of section 9 (production and irreversible deletion, by click only);
  - in the terminal, it is the normal Claude Code conversation: your utterance is typed into it, and it speaks when the
    turn ends.
- **Your utterance to a project assistant is shown before it goes (decided).** The sentence appears on the face for
  about three seconds and goes on by itself, unless you say "não" ("no") or correct it. With TARS, which does not touch
  code, it goes straight.
- **The spoken answer is a summary only when that shortens it (built, ADR-0041 and ADR-0051).** The final answer is
  cleaned locally: no code, tables, headings, link targets or marks. Up to 900 characters of what is left, about 60 s,
  it is spoken whole, at once. A longer answer, one made mostly of code or tables, or one in another language goes to
  a fast model, which condenses it to at most half its words and 75 words, with the question to you when there is one.
  A summary that keeps more than three quarters of a long answer is not used. If it takes more than 8 s or fails, the
  voice says whole blocks: a paragraph, a list or a quote is read to its end or not started, never a sentence cut at a
  colon. The full text stays in the terminal, and the voice ends there, without saying the rest is on the screen.
- **TARS's notices are marked, and your reply goes back to TARS (built, ADR-0041).** While a project conversation is
  attached, TARS's speech starts with "Aviso:". What you say in the window right after it goes to TARS; outside that
  window, it goes to the project conversation.
  code, it goes straight. If the conversation is working when the three seconds end, the sentence waits, and is typed
  when the session is idle with no open question (section 11).
- **The spoken answer is a summary.** A code agent's answer is long, with tables and code. The voice says one or two
  sentences, and the full text stays in the terminal and in the caption.
- **TARS is still the one who coordinates.** Sending a request to a project's assistant is the same "request to an
  agent" of section 7, with the same rules.

**What this reopens:**

- ADR-0029, item 1, again: the service goes back to driving whole Claude Code conversations, now those of the project
  assistants. It needs a decision of its own before building.
- Listening with more than one name: one wake phrase per assistant, and the measurement of how much they get confused.
- A conversation does not stay open in two places (section 6.1): the switch between the service and the terminal
  applies to each assistant.

## Sources

Consulted on 28/11/2026.

- Default persona: [IMDb, character](https://m.imdb.com/title/tt0816692/characters/nm0410347),
  [TV Tropes](https://www.tvtropes.org/pmwiki/pmwiki.php/Film/Interstellar),
  [Interstellar Wiki](https://interstellarfilm.fandom.com/wiki/TARS?oldid=6258),
  [DEV Community](https://dev.to/ben-santora/revisiting-interstellars-cooper-and-tars-4m1g).
- Wake word: [openWakeWord](https://raw.githubusercontent.com/dscripka/openWakeWord/HEAD/README.md),
  [per-person verifier](https://github.com/dscripka/openWakeWord/blob/main/docs/custom_verifier_models.md),
  [Home Assistant wake word guide](https://www.home-assistant.io/voice_control/create_wake_word),
  [end of the Porcupine free plan](https://community.home-assistant.io/t/fyi-picovoice-confirmed-free-tier-accesskeys-will-stop-working-after-june-30-2026/1012744),
  [Vosk grammar](https://unpkg.com/@solyarisoftware/voskjs@1.2.8/examples/grammars.md).
- Speech: [Kokoro, Portuguese voices](https://thomazrb.github.io/posts/python-tts-kokoro),
  [local Kokoro](https://localaimaster.com/blog/kokoro-tts-local-setup).
- Transcription: [whisper.cpp](https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/README.md).
- Face: [Siri Wave](https://21st.dev/@40973894/components/siri-wave.md),
  [Dither Orb](https://21st.dev/@aadixc0de/components/dither-orb.md),
  [LiveKit, visualizers](https://docs.livekit.io/frontends/agents-ui/audio-visualizer/custom.md).
- Brain: [Agent SDK, continuous input](https://code.claude.com/docs/en/agent-sdk/streaming-vs-single-mode),
  [Agent SDK, MCP servers](https://code.claude.com/docs/en/agent-sdk/mcp). The limit on text that arrives whole is in
  `docs/plan.md` of `crowd-control-classic`.
- Mac: [mac-mcp-server](https://glama.ai/mcp/servers/@laststance/mac-mcp-server/blob/283f762237110aba06972f7f2d2ffa9389f8dbeb/README.md),
  [macos-mcp](https://raw.githubusercontent.com/jeomon/macos-mcp/HEAD/README.md).
- Teams: [Teams MCP server, Microsoft](https://learn.microsoft.com/et-ee/microsoft-agent-365/mcp-server-reference/teams),
  [teams-mcp, community](https://mcpservers.org/servers/floriscornel/teams-mcp).
- VS Code: the window commands and the panel's permission list were read in VS Code 1.148 installed on this machine.
