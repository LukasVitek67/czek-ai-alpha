<!-- Detailed version of the in-app help, only for the help chat (src/help/answer.js). Users see src/help/topics.js instead.
One "## id" section per page, the same ids as in topics.js (test/help.js checks it). Labels: Czech UI (English UI). -->

## first-chat
The box at the bottom of the window is the message field: "Co chceš udělat?" ("What do you want to do?"). The user writes the goal in normal words, no special syntax. Good prompts say what the result should be, for whom, and what must not change. Example: "Udělej web pro kavárnu, jedna stránka, otevírací doba a mapa."
Buttons in the field, left to right: plus = attach files, Tvorba (Build) = mode (Tvorba/Build or Plán/Plan), model button (e.g. "Max"), arrow = send. Enter sends, Shift+Enter makes a new line. The arrow is yellow when there is something to send.
A new chat: "+ Nový chat" (New chat) in the left panel, or the pencil icon at the top when the panel is closed. Each chat has its own history; a new task is better in a new chat because the context stays short.
While the agent works, its steps appear in the chat ("Prozkoumáno", "Použity 3 nástroje") and can be unfolded. When it finishes, a bar with the result appears above the message field (see result).
If the send arrow does nothing: the field is empty, or models are still loading in the first seconds after start (the button then waits and sends by itself).

## folder
The agent reads and writes only inside the open project folder; it asks before touching anything outside. Open the left panel with the first icon at the top left. Tabs there: "Složky" (Folders) and "Chaty" (Chats). In Složky the plus opens a folder picker with recent and pinned folders. Shortcut Ctrl+O opens a project too.
Pick the folder of ONE project, not a folder full of projects; the picker warns about it and offers the projects inside, because the agent wanders between them.
A folder that contains its own code for the agent (extensions, tools, MCP programs) shows a card "Otevřít složku …?" (Open the folder …?). Open it only when the user knows where the folder comes from.
Chats belong to the folder in which they were started. Switching the folder shows its chats. An empty folder is fine for a new project: create it in Windows first or type a new name in the picker.

## presets
The start page of a new chat asks "Co má být hotové?" and lists focuses: Podle zadání (from what you write, default, first in the list), Web Studio (websites), Návrh na plátně (design in FigCraft), Webová aplikace (web app), Backend a API, Oprava chyby (fix a bug), Hra a 3D (game and 3D), Školní projekt (school project: simple code with explanations), Úklid a zrychlení (refactor), Zpětná analýza (reverse engineering). Own presets are at the end.
A focus gives the agent a workflow plan and matching skills. The plus next to an item, or Shift+click, combines up to 4 more. "+ Vlastní preset" (+ Custom preset) lets the user describe their own; a model writes the plan and it is saved to the list. "Pravidla výstupu" (Output rules) sets rules for answers.
The focus is chosen only before the first message of a chat. To change it, start a new chat. The whole list can be hidden in Nastavení → Dovednosti a oprávnění → Zaměření nového chatu (Focus of a new chat).

## setup
Opens by itself on the first start, later from Nastavení → Obecné → Nastavení krok za krokem (Settings → General → Step-by-step setup). Steps: Jazyk a vzhled, Modely zdarma, Tvoje předplatné, Jak má agent pracovat, Záloha, Zkouška.
Until everything is done, a line "Nevyužíváš czek-ai naplno" stays above the message field; the cross hides it until the next start, "Dokončit nastavení" opens the guide. The last step really asks a model and says how long it took.
The app also works with zero keys, only with lower limits, because services without a key share the limit per internet address (bad in a classroom).

## models
Click the model button in the message field (or Ctrl+' , or the command /model). A window opens with service icons on the left: czek-ai, Claude, ChatGPT, Gemini, below them other connected services; the plus at the bottom left adds a service (Nastavení → Připojení). A grey icon = that subscription is not connected yet; click it and "Přihlásit" (Sign in) or "Zapnout" (Turn on) is right there.
Under the czek-ai icon there are only groups ("tiers"): Max = strongest verified models, default; Code = specialists for code; Context = models that take very long texts; Fast = small quick models; Reserve = backups and local models; Auto = picks by task. In a group the app starts with the best available model; when it is silent, overloaded or out of its limit, the next one takes over, so a group is more reliable than one model. The switch "Podrobný výběr" (Advanced view) at the bottom adds single models, strongest first; a single model has no such backup.
Under Claude, ChatGPT and Gemini there are the current main models; the switch "Starší modely" (Older models) shows the rest (for Claude e.g. Opus 5.5 down to 4.5, Sonnet 5.5, 5 and 4.6, Haiku 4.5). Typing searches all services at once. Keyboard: arrows, Enter to pick, Left = services, Right = effort, Esc closes. The model can be changed in the middle of a chat; the new one sees the conversation.
Order of models in groups: Nastavení → Modely → Pořadí v tierech. Below the chat a line "Naposledy: …" shows who answered.

## effort
Effort = how long the model thinks before it answers. It is the right column of the model window and shows only for models that have it (Claude, ChatGPT, Gemini and some others): Auto, Low, Medium, High, some also Max or Extra high. The chosen level is written next to the model name on the button.
Higher effort = better on hard bugs, design and long tasks, but slower and it uses the plan limit faster. Low = quick small edits. Auto (default) picks by the message: small edits and short questions Low, normal work Medium, finding the cause of a bug, security, refactoring and big requests High; "continue" keeps the last level; Plan mode is one level higher. Auto never picks Extra high or Max. Opus 5 and newer and Fable always get Medium in Auto. For Claude, ChatGPT and Gemini the line below the chat shows the level really used, e.g. "effort high (auto)". The groups Max, Code… have no effort, czek-ai sets it itself.
Missing the newest Claude models (e.g. Opus 5.6)? They come from the Claude Code program on this computer; an old version does not know them. In the model window under the Claude icon there is a line with the button Aktualizovat (Update); the same button is in Nastavení → Předplatné. After the update the list refreshes by itself.

## plan
The button Tvorba (Build) in the message field switches the mode. Tvorba (Build) = the agent edits files and runs commands. Plán (Plan) = it only reads and proposes, it does not change files. Shortcut Ctrl+. switches between modes. Good workflow: Plán for a bigger task, read the proposal, then switch to Tvorba and write "udělej to" (do it).
Own presets and focuses can appear in the same menu as further modes.

## attach
The plus in the message field opens a file picker. Files can also be dragged into the window, and a screenshot pasted with Ctrl+V (Win+Shift+S makes one). Typing @ lists project files and helper agents; choosing a file puts a reference into the message, the agent then reads it.
Images work even with models that cannot see: czek-ai saves the picture into the project (.czek/obrazky) and lets a model with vision describe it. A picture attached to a Claude, ChatGPT or Gemini model goes directly to it.
PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx) and LibreOffice files can be attached the same way, or the agent reads them in the project: czek-ai turns them into text on the computer, so every model understands them, also a local one. Pictures inside them and scans without text are not read. Old .doc and .xls files must first be saved as .docx or .xlsx.
A problem on a web page is easier to point at with Vybrat prvek (Pick element) in the Browser panel.

## permissions
Default: normal edits and commands inside the project run without questions, risky or outside actions open a card above the message field with the buttons "Povolit jednou" (Allow once), "Vždy povolit" (Allow always) and "Odmítnout" (Deny). The agent waits as long as needed. Allow always remembers the same kind of action.
Under the message field is a switch "Ptát se na oprávnění" (Ask for permission) / "Povolovat vše" (Allow everything), same as Bypass in Nastavení → Dovednosti a oprávnění. With "Ptát se" the agent works freely inside the project folder (edits, commands) and asks before it touches files outside the folder and before it reads secret files such as .env; the same holds for Claude Code, Codex and Antigravity. With "Povolovat vše" the app approves everything automatically in all chats, even after a restart: the agent may run commands, read secrets and change or delete files outside the project. The app asks for confirmation before turning it on. Recommend it only for trusted projects.
A few destructive commands (deleting the home folder, killing other programs) are refused even then.
Claude Code, Codex and Antigravity use the same cards.

## queue
While the agent works, a small bar above the message field shows the mode: "Fronta" (Queue): Enter puts the message after the current task. Click switches to "Poslat hned" (Send now): the message goes to the agent immediately and it takes it into account during the work. The choice is remembered.
Queued messages are listed; they can be edited, moved up and down, removed, or the queue can be paused ("Pozastavit").
The send arrow becomes a square while working: it stops the agent at once. Esc in the message field stops it on the second press within 3 seconds, so a key sent by the agent's own test script cannot stop it by accident. Files changed so far stay; undo them with Vrátit zprávu. Claude Code and Antigravity read a message sent now at the end of their current turn.

## progress
While the agent works, one line in the chat shows what it is doing now (the running command or the file) and how many actions it has done; a click unfolds all of them. The line under the message field shows the model and the time since the message was sent.
For a task with several steps a list "Postup" (Progress) appears above the message field: a tick = done, the yellow circle = the step the agent works on now, an empty circle = waiting. A click on the heading collapses it to one line with the current step; the choice is remembered. When the work is finished it folds to "Hotovo 5 z 5" (Done) and the next message removes it. After an error or Stop it stays where the work ended ("Zastaveno").
Who fills it: Claude Code, Codex and Antigravity send their own task list; the free models report the step together with their normal work, so the list costs no extra request. No list = a small task, or a weaker model that did not send one (the work itself is not affected). The user cannot edit the list; to change the plan, write a message.

## undo
Point at your own message in the chat; icons appear under it: "Vrátit zprávu" (Undo message) and copy. Undo returns the project files to the state before that message, including work by Claude Code, Codex and Antigravity, and puts the message text back into the field so it can be rephrased. To go back several messages at once, use the icon at the older message: everything after it is undone too. Command /undo does the same for the last message.
A bar then shows the undone messages with "Obnovit zprávu" (Restore message), which brings everything back until a new message is sent.
Not covered: things outside the project folder, installed programs, sent e-mails, databases, pushed commits. For a longer history use version control (git). For one bad change it is enough to write to the agent what is wrong.

## result
When the agent finishes a page or a program, a bar above the message field shows the file with buttons: "Otevřít" (Open; a website opens, a program runs, "Spustit" = Run), "Otevřít složku" (Open folder), "Kopírovat cestu" (Copy path), and a cross to hide it.
Files are in the project folder. A dev server started by the agent runs in the background and ends with the app. If a test failed, a button to let the agent repair it is offered.
No bar = the agent created nothing that can be opened; look into Změny or Soubory.

## find
"Hledat" (Search) at the top of the left panel, above Nový chat, or Ctrl+K opens one box for chats, folders and commands. Filters: Vše (All), Tato složka (This folder), Připnuté (Pinned), Pracují (Running), Příkazy (Commands), and K vyřízení (Needs attention) when an agent waits for an answer. Typing > shows only commands. Arrows choose, Enter opens, Esc closes. Ctrl+Tab goes to the next chat.
Pin a chat: command "Připnout chat" or the three dots next to the chat in the left panel (also rename, archive, delete, mark unread, snooze). Deleted chats cannot be restored from the app unless sync is on.

## history
Icon with the clock in the right rail, "Historie chatu" (Chat history), Ctrl+F. It lists the user's tasks in this chat; "Přečíst zprávy" unfolds the text, "Změny →" shows the changes of that task. The search ignores accents.
"Vytvořit větev chatu" (Create chat branch) copies the chat up to the chosen answer into a new chat; the original stays. Files on the disk are shared by both, only the conversation splits.

## keys
Where: Nastavení krok za krokem → Modely zdarma (easiest, with instructions), or Nastavení → Klíče zdarma (Settings → Free keys; the recommended services are at the top, all 50+ below under "Další služby", search box). Recommended services: Google Gemini (fastest, about 500 requests a day, only for people aged 18+), OpenRouter (50 a day), NVIDIA NIM (up to 10,000 a day, slower at peak times), Z.ai (GLM Flash, reads images), OpenCode Zen. Three keys are enough: when one runs out, another takes over.
Steps: Otevřít stránku (Open page), sign in or create a free account there, create an API key, copy it, paste it into the field and press "Uložit a ověřit" (Save and check). The app says right away whether the key works. A key pasted under a wrong service is recognised by its beginning and saved to the right one.
Keys are stored encrypted on this computer and leave it only to the service itself, or to the user's private GitHub when they turn on key sync. Never ask the user to paste a key into the help chat.
AIHubMix is not free any more: without topping up it gives only 10 trial requests. A paid key of a service would cost money; free ones do not need a card.

## plans
Nastavení → Předplatné (Settings → Subscriptions). Three cards: Claude (program Claude Code; plans Pro, Max), ChatGPT (program Codex; Plus, Pro), Gemini (program Antigravity; free, Google AI Pro, Ultra). Gemini CLI ended for personal accounts on 18 June 2026, that is why Gemini works through Antigravity.
"Nainstalovat a přihlásit" (Install and sign in) runs the maker's official installer, then opens the sign-in page in the normal browser. "Přihlásit" only signs in. If Claude's page shows a code, paste it into the field on the card and press Potvrdit. czek-ai never sees the password and stores no sign-in, the program does.
The switch offers its models in the chat. Then click the model button in the message field, the Claude, ChatGPT or Gemini icon, and pick a model. The work is done by the original program with the limits of the plan, never through the paid API; if the program is set to an API key, czek-ai refuses to send work and says so.
Links on the card: Otevřít Claude Code (opens the original program in a terminal at the bottom, in the same conversation), Aktualizovat (Update), Odhlásit nebo změnit účet (Sign out or switch account; signs out on the whole computer).
Section "Další předplatné, přes OpenCode": ChatGPT, GitHub Copilot and similar, where the plan supplies only the model and the czek-ai agent does the work.
When the plan's limit is reached, the chat says when it resets; switching to another model continues the same chat.

## artifacts
Real Claude artifacts are pages on claude.ai: interactive pages, visualisations, apps, 3D models (type 3D Builds with files for printing). They need a paid Claude plan and Claude Code 2.1.281 or newer: Nastavení → Předplatné → Claude → Aktualizovat.
How: choose a model under the Claude icon, write e.g. "Udělej artifact: 3D model držáku na telefon". Claude hands the request over, the original Claude Code opens at the bottom of the window in the same conversation and makes the artifact. Its page opens in the Browser panel next to the chat.
First time: 1) Claude Code asks whether you trust the folder; the preselected answer is "No, exit", choose "Yes, I trust this folder". 2) The Browser panel needs one sign-in to claude.ai, because the artifact is private and visible only to its owner. Sharing is done on claude.ai.
Later changes: write them in the original window, or in the chat and ask for the artifact again. Close the original window (Ctrl+D twice or the cross on its tab) before continuing in the chat. Other models cannot make claude.ai artifacts; they make a normal HTML file in the project instead.

## usage
Nastavení → Využití (Settings → Usage). Tabs Max, Code, Context, Fast, Reserve. Left = previous model and why it ended, middle = the current one or the one that will start, right = the next ones. "Ukázat všech … modelů" lists the whole group with states: ready, limit used up (and when it returns), slow, silent.
"Poskytovatelé dnes" (Providers today) shows calls and what is left at services with a known daily limit. "Tvoje předplatné" shows percent left of Claude, ChatGPT and Gemini plans.
A small ring next to the chat title and near the profile opens Kontext: how much of the model's memory the chat uses. When it fills up, the chat is summarised automatically; starting a new chat for a new task is better. /compact does it by hand.
Most free limits reset at midnight UTC (1:00 or 2:00 in Czechia), Google at about 9:00.

## local
Nastavení → Lokální AI (Settings → Local AI) shows what is in the computer (graphics, RAM, free disk) and which model suits it. One button, "Stáhnout a spustit" (Download and start), gets the engine (llama.cpp, 31 MB, or 660 MB for NVIDIA cards) and the model, starts it and tries a tool call; a paused or broken download continues where it stopped. Then choose the model in the model window under "V tomhle počítači" (On this computer); it starts by itself with the first message and frees the memory after 5 minutes of quiet.
What fits: 16 GB RAM without a graphics card = models of 3 to 9 GB; a 12 GB card with 32 GB RAM = Qwen4 35B (34 GB download), the strongest one. Under 9 GB of RAM no model that can work with files fits. The first message in a project is slow because the model reads the whole instructions; the line under the message field shows how far it is.
"Vlastní model" (Your own model) adds any GGUF file from Hugging Face as author/name:variant or a link. Možnosti (Options): Kontext (context length), Přemýšlení (thinking: full, short, off; short is faster on a weak computer), Počítá (graphics or processor only), Uvolnit paměť (when to free the memory), folder with the files.
Ollama, LM Studio or llama-server: when it runs, a switch on the same page puts its models into the chat. Ollama cuts long prompts, so the switch adds a copy of the settings with a 32K context.
"Jiný počítač v síti" (Another computer in the network): the address of a server with a model, e.g. a home PC with a graphics card running llama-server or Strata, plus its key; its models then appear in the chat and the messages go only to that computer.
"Výzkum pro ostatní modely" (Research for other models) on the same page is Ajax 9B by PewDiePie, a model trained to search (6.1 GB, Apache 2.0; its author removed the refusals, so it does not turn questions down). After the download every model in the chat except local ones and the subscription programs gets the tool research: it asks Ajax one question, Ajax searches the web, reads pages or long project files on this computer and returns a short answer with sources. Free cloud models cannot search the web without it. It is free and keeps long pages out of the cloud model's memory. Only search words and page addresses leave the computer. The line under the message shows what Ajax is doing. Minutes per question without a graphics card, much faster with one. The switch "Ostatní modely se ho smí ptát" turns it off. Ajax running on another computer (Jiný počítač v síti) or in Ollama is used too. It can be wrong; the answer names its sources.
Strata, another engine for large models on strong cards, is at the bottom of the page (shown with a graphics card).
Nothing from a chat with a local model leaves the computer: tools that ask other AI models are switched off there. Local models are weaker than Max but have no limits.

## websearch
Every model in the chat can search the web by itself, without a key and for free; just ask ("what is the newest Node.js LTS", "find out…"). Ask for a source if you want the address. Questions about versions, prices, dates or the end of support make it search first. The search goes through the public services Exa and Parallel: only the search words leave the computer. A chat with a local model does not search, so nothing leaves the computer there. From a long page the model gets the part about the question, the whole text stays in a file.

## browser
Icon Prohlížeč (Browser, a globe) in the right rail opens a real browser in the right panel. The agent uses the same one: it opens the site, clicks, fills forms and reads errors, and the user watches or clicks too. Type an address, also http://localhost:3000.
Size menu: Podle panelu (Fit panel), Telefon, Tablet, Počítač; the arrow next to it rotates. "Vybrat prvek" (Pick element): click a spot on the page, then "Vložit do zprávy" puts a description of that element into the message, and the user adds what to change.
When the agent meets a login or a CAPTCHA, a yellow bar asks for help; do it in the panel and press "Hotovo, pokračuj" (Done, continue). Sign-ins stay saved in this panel only. Google refuses sign-in in it for some sites, then the page opens in the normal browser.

## canvas
Icon Plátno (Canvas, a palette) in the right rail or Ctrl+Shift+G opens FigCraft, an open-source editor similar to Figma, next to the chat. The first opening downloads about 13 MB. Write what to design ("navrhni úvodní obrazovku appky na běhání, tři varianty"); choosing the focus Návrh na plátně gives the best results. The user can move and edit everything while the agent works.
Designs are saved into the folder design/ of the project (Ctrl+S). Then ask the agent to build the chosen design in code.

## agents
Icon at the top of the right rail or Ctrl+Shift+J. Tab Nový běh (New run): write the shared task, "+ Přidat agenta" adds rows (up to 4), each with a mode and a model, then "Spustit agenty". With at least two subscriptions on, "Porovnat moje předplatné" prepares Claude Code, Codex and Antigravity with one click; each uses the limits of its plan.
Plán (Plan) is safe for comparing ideas. When agents edit files, each gets its own copy of the project (git worktree; the project needs git and at least one commit). In the comparison you can take over single files ("Převzít soubor") or continue with one of them in a side chat.
Tab Aktivita returns to running and finished runs; the bin deletes a copy. All copies are listed in Správa verzí → Kopie projektu (Worktrees). Tab Připojení adds own programs that speak ACP.

## panel
Everything from the right rail (Agenti, Soubory, Správa verzí, Změny, Historie chatu, Prohlížeč, Plátno, Úlohy, Akce projektu, Uložené zprávy, Sdílet chat) opens in one right panel as tabs at its top. A second click on the same icon returns to the tab that is already open, at the same place; the cross closes a tab, the double arrow at the end hides the whole panel and keeps the tabs. The edge of the panel changes its width; on a narrow window the panel covers the chat.

## files
Icon Soubory in the right rail or Ctrl+Alt+E. The tree shows the project; the search box finds by name, the icon </> next to it searches inside files. The plus creates a file or a folder. Several files can be open in tabs.
Editing: change the text, Ctrl+S saves, Ctrl+F finds, Ctrl+G jumps to a line. "Přidat do zprávy" sends the selected lines to the message as a reference. Unsaved edits are backed up; if the agent changed the same file meanwhile, the app asks which version to keep.
Limits: text files up to 2 MB; .env and similar secret files are hidden on purpose. Pictures and binaries open from the folder.

## changes
Icon Změny in the right rail or Ctrl+Alt+R; also a click on a changed file in the chat. Green lines were added, red removed. The menu on top chooses the scope: this chat, one task, the working folder, or a git branch. "Vedle sebe" (Side by side) shows old and new next to each other. The tick marks a file as checked.
Click a line to write a note. Notes collect below and "Vložit do zprávy" adds them to the message; nothing is sent until the user sends it. Esc closes the panel.

## git
Icon Správa verzí (Version control) in the right rail or Ctrl+Alt+G. Its tab "Kopie projektu" (Worktrees) opens, creates and removes separate copies of the project on their own branch, so two agents do not overwrite each other. A commit = a saved version with a description. No git in the folder yet? The panel offers to create it. Steps: plus next to files (or "Připravit vše") puts them into the commit, write a message or press "Navrhnout zprávu" (Suggest a message), press Commit. Tab Historie lists versions and their changes.
Branches: click the branch name. Push and pull arrows appear when the project is on GitHub; tabs for issues and pull requests need GitHub CLI signed in (gh auth login). The app never commits or pushes by itself unless automatic backup is on.
To go back to an older version ask the agent, e.g. "vrať index.html do verze z minulého commitu".

## terminal
Akce projektu (Project actions), Ctrl+Alt+P: lists commands from package.json (dev, test, build…); the triangle runs one, its output opens below, the square stops it. Commands of the project run on the user's computer with their rights.
A plain terminal: Ctrl+` (the key under Esc) opens and closes the panel at the bottom; plus adds a tab. The original Claude Code, Codex or Antigravity opens in the same place. The agent runs commands by itself, a terminal is not needed for normal work.

## tasks
Icon Úlohy or Ctrl+Alt+T. A task = 1 to 12 prompts that run one after another in a new chat. "+ Nová úloha": name, steps, model, and when: by hand, once, on workdays, daily, or every 15 minutes to 7 days. It runs only while czek-ai is open; a missed time is not caught up during the night. Permissions apply as in a chat, so a task that needs approval waits for it.
Result and errors are in the chat the task created.

## prompts
Icon Uložená zadání or Ctrl+Alt+S. "Uložit koncept" (Save draft) stores the text now in the message field, "+ Nový" creates one from scratch. A prompt belongs to this project or to all projects. Clicking it inserts the text into the message, nothing is sent. It can also start parallel agents.

## commands
Type / as the first character. Useful: /ralph (repeats the task until it is done and verified; /ralph-stop ends it), /unlazy (thorough work with written criteria), /fix-build (repairs build errors until it passes), /ideas (20 quick ideas), /minimal (the smallest possible change), /review (checks the current changes), /init (writes AGENTS.md, notes about the project for the agent), /compact (summarises a long chat), /undo. After the command write what it should do. Skills can appear in the list as well. Open-ended requests such as "vylepšuj dál" or "keep improving" go on by themselves, round after round, for up to 3 hours with every model and also with Claude Code, Codex and Antigravity; every round uses the limit. Stop or a new message ends it; switch: Nastavení → Dovednosti a oprávnění → Pracovat, dokud je co dělat.

## share
Bottom icon in the right rail, "Sdílet chat". Choose 15 minutes, 1 hour or 4 hours, press "Vytvořit jednorázový odkaz". The link is for one reader and shows the last 12 visible messages and new answers. The reader can suggest text but cannot run agents or see files. "Ukončit přístup" ends it at once.
The link works on this computer (127.0.0.1); another device needs an SSH tunnel, which is meant for experienced users. For a friend it is simpler to copy the text or send the finished files.

## look
Nastavení → Obecné. Motiv: Podle Windows, Tmavý, Světlý. Jazyk: Čeština or English; the window reloads. Zvětšení: minus, 100 %, plus; also Ctrl + mouse wheel or Ctrl+plus and Ctrl+minus. Celá obrazovka = full screen. Jméno profilu is the name shown at the bottom left; it saves itself when you press Enter or leave the field.
Font, sounds and editor shortcuts: Nastavení OpenCode in the same place.
Cannot find a setting? The field "Hledat v nastavení" (Search settings) at the top left of settings finds it by a word, e.g. motiv, klíč, Gemini, záloha; a click opens the page and marks the row.

## sync
Nastavení → Záloha a synchronizace (Settings → Backup and sync). "Synchronizovat přes GitHub" stores chats and history in the user's own private repository and loads them on another computer with the same GitHub account. More options appear after it is on: "Synchronizovat i API klíče" also stores keys; they are readable to anyone with access to that repository, so turn it off if unsure.
Needed once: install GitHub CLI from cli.github.com and run gh auth login in a terminal. The first sync can take minutes; "Synchronizovat teď" runs it by hand.
Project files are a different switch lower on the same page: Projekty → Zálohovat projekty automaticky; each project gets its own private repository, .env and keys are never uploaded.

## skills
Nastavení → Dovednosti a oprávnění. Switches: Stručné odpovědi / Short answers (Caveman, saves limits), Bypass (approves permissions automatically, risky), Zaměření nového chatu (the list of focuses on the start page), Nabízet agentovi i moje dovednosti z Claude Code (longer prompt). "Skills a návody" opens the list of all skills with descriptions, Ctrl+Shift+K.
Skills are instructions the agent loads when they fit the task (design, debugging, tests, fonts, 3D…). The user does not have to call them; writing "použij skill X" forces one.

## update
The app checks for a new version by itself and shows a card at the bottom right with the main news: "Restartovat do nové verze" installs it, "Teď ne" waits. By hand: Nastavení → Obecné → Verze → Zkontrolovat aktualizace. Chats, keys and settings stay. A working agent would be stopped by the restart, so let it finish.
The portable version cannot replace itself; it opens the download page. The installer version starts faster and is recommended. All versions and news: github.com/LukasVitek67/czek-ai-alpha/releases.

## background
Closing the window does not quit czek-ai (Windows, on by default): the window only hides, the agent finishes its work, notifications still come and the icon stays next to the clock. Windows may hide it behind the small arrow there; drag it out to keep it visible. Click the icon, or start czek-ai again, to open the window.
To quit completely: right-click the icon → "Ukončit czek-ai" (Quit czek-ai), or Ctrl+Q in the window. A working agent stops then. The icon menu also shows whether the agent is working and with which model, and opens Nastavení (Settings) and Monitor.
Switches are in Nastavení → Obecné: "Běžet na pozadí po zavření okna" (off = closing the window quits the app) and "Spustit po přihlášení do Windows" (starts without a window and waits next to the clock; only the installed or portable app, off by default). On Linux the first switch is off until the user turns it on, because some desktops do not show such icons.

## shortcuts
Ctrl+K chats and commands, Ctrl+Tab next chat, Ctrl+F search in the chat, Ctrl+P find a file, Ctrl+Alt+R changes, Ctrl+Alt+E files, Ctrl+Alt+G version control, Ctrl+Shift+J agents, Ctrl+Alt+T tasks, Ctrl+Alt+S saved prompts, Ctrl+Alt+P project actions, Ctrl+Shift+G canvas, Ctrl+, connections, Ctrl+. switch Build/Plan, Ctrl+` terminal, Ctrl+Shift+D monitor, Ctrl+Shift+K skills, F1 help, Esc close a panel, Ctrl+Q quit. More editor shortcuts: Nastavení → Obecné → Nastavení OpenCode.

## slow
Usual causes, most likely first: 1) free daily limits are used up, 2) the services are overloaded in the afternoon and evening, 3) no internet, 4) a single model was chosen instead of a group, 5) a very long chat.
What to do: look at Nastavení → Využití how many models are ready; switch the model to Max; add free keys (three from different services) or sign in to a subscription; start a new chat for a new task. The message "vyčerpaný limit" or "429" means a limit; it returns usually after midnight UTC.
Services without a key share the limit for one internet address, in a school or office it runs out fast; an own key solves it. The first answer after start can take longer because models are loading (up to about a minute).
An agent that repeats the same step is stopped by the app; write more exactly what the result should be.

## stuck
Symptoms: empty or black window, model menu without the groups, a button that does nothing. The app watches the window and usually repairs it within a minute.
By hand: Nastavení → Modely → Obnovit seznam modelů (restarts the chat window, save the draft first). If settings cannot be opened, quit czek-ai completely (Ctrl+Q, or right-click its icon next to the clock → Ukončit czek-ai; closing the window only hides it) and start it again; chats are saved. After an update the first start can be slower.
Still broken: Nastavení → Data a diagnostika → Report o výkonu makes a report that can be attached to an issue on github.com/LukasVitek67/czek-ai-alpha/issues. Check first that it contains nothing private.

## diagnostics
Nastavení → Data a diagnostika. Monitor modelů a appky (Ctrl+Shift+D): parts of the app, each model with its state, speed and errors, last calls. Zkontrolovat modely sends one tiny request to each model and moves broken ones back. Úplný log records whole questions and answers on this computer; it can contain private text, turn it off if unwanted. Logovat úplně všechno (Log everything) is for finding bugs: it records every click, call, tool, model request and answer, network traffic of the app, OpenCode and OmniRoute, started programs, file writes, what was visible in the chat and performance. It starts and stops at once without a restart, stays on this computer for 7 days (5 GB at most), leaves out keys and passwords but contains whole chats and file contents. Row Záznam below it: Přehled writes what failed, what was slow and what was seen in the last hour; Složka opens the files; Smazat (click twice) deletes them. Traffic inside Claude Code, Codex and Antigravity to their own servers cannot be recorded, only what goes between them and czek-ai. Otevřít složku s logy opens the files. Report o výkonu summarises speed and errors.

## privacy
Messages, attached files and the project files the agent reads go to the service of the chosen model. Free services may keep them or use them to improve their models (Google says so for the free Gemini API); paid plans follow the account's own privacy settings. Local models send nothing out.
On this computer stay: chats, keys (encrypted), logs. They leave it only with sync (private GitHub), when sharing a chat, or as anonymous model statistics (which model worked and how fast, no texts; Nastavení → Data a diagnostika → Posílat anonymní statistiky).
The app refuses to show secret files like .env in the editor and masks keys in logs. The full log keeps everything that happened, also every message to and from Claude Code, Codex and Antigravity; it never leaves the computer by itself. Do not put passwords into messages. This help chat sends only the question and the help texts to a free model.
