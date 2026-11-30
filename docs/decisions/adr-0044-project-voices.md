# ADR-0044: each project keeps its own voice

## Context

The owner drives several projects at once by voice, one VS Code window per project, and the assistant follows the
focused window. Every project without its own assistant file shares the assistant of the projects folder, so a voice
chosen in one window changed the voice of all of them. The owner wants each project to keep its own voice, on his
machine, across restarts, applied whenever that project becomes the active one. Some of the project folders are team
repositories, so nothing can be written inside them.

The model and effort are not part of this decision. They belong to each conversation and stay with the Claude Code
session, which already keeps them.

## Decision

1. **One file in the service's data directory, `project-voices.json`**, readable only by the owner (0600), written
   whole through a temporary file and a rename, as in ADR-0043. It holds one voice per project folder. A folder matches
   its entry through the same real path rule as ADR-0043. It holds no secret:

   ```json
   { "version": 1, "projects": [{ "folder": "/dev/shop", "voice": "pf_dora" }] }
   ```

   A file that cannot be read counts as nothing kept. Nothing is written inside a project folder.
2. **The active project** is the folder of the focused window, when the window's assistant is the one of the projects
   folder and the folder is not the projects folder itself. A window on a folder with its own assistant file keeps that
   assistant, as before. The projects folder itself is not a project.
3. **The voice in use.** The assistant speaks with the active project's voice when it has one, and with its own voice
   (the assistant file or the settings) otherwise.
4. **Choosing a voice.** A voice chosen while a project is active is kept for that project, by every path that changes
   the voice: the settings route, the identity route, the native window menu and the brain's `setting_change`. The
   assistant file and the stored settings stay as they were. A voice that is not installed is refused before, as today.
5. **Changing window.** A change of the focused window tells the voice pipeline at once, so the next sentence uses the
   new voice; a sentence already being spoken is not cut.
6. **The face shows the voice in use.** The service records `assistant.project_voice_changed` with the active project's
   voice, or `null` when no project voice applies, and the screens put it over the stored and declared voice.

## Alternatives set aside

- **An assistant file per project.** It would reuse the persona header, but it writes inside the project folder, and
  some of them are team repositories.
- **Keeping the voices in the workspace settings.** The settings are one object for the whole service and travel in
  every snapshot; a per-folder map there mixes the owner's machine paths into what the screens read for everything.
- **A voice per conversation (Claude session).** The owner chose the project folder: the voice tells which project is
  speaking, whatever conversation of it is connected.
- **Restoring the voice from the event log.** The log says what the face showed, not what the owner chose, and it is
  not read before the window says where it is.

## Consequences

- Choosing a voice with a project window open no longer changes the voice of the other projects. To change the voice
  of the projects folder's assistant, the owner chooses it with a window on the projects folder.
- Until a window reports its folder after a restart, the assistant speaks with its own voice.
