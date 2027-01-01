<p align="center">
  <img src=".github/janus-hero.png" width="200" alt="A split-screen monitor with a controller for each player">
</p>

# Janus Split Screen

Split-screen local multiplayer for PC games on Linux. Janus runs one copy of
the game per player, each in its own window on your screen(s), and each copy
only sees its own player's controller. Games that only support online
multiplayer can still be played together on one PC: the copies connect to
each other over the game's own LAN mode, a local server or an emulated Steam
(Goldberg), and every player keeps their own saves.

It works with Steam games, both native Linux and Windows games run through
Proton, and with games from outside Steam, such as **Minecraft: Java
Edition**, which Janus sets up and launches by itself.

**Website, downloads and the handler hub: <https://janus-split-screen.org>**

<p align="center">
  <img src="https://janus-split-screen.org/static/img/docs/bigpicture-games.webp" width="49%" alt="Janus Big Picture: the games with a handler">
  <img src="https://janus-split-screen.org/static/img/docs/bigpicture-players.webp" width="49%" alt="The players screen: two players, one above the other">
</p>

## Requirements

- **KDE Plasma on Wayland** (Steam Deck desktop mode, Bazzite, Kubuntu, Fedora
  KDE, Arch + Plasma, ...). SteamOS **Game Mode** works too: Big Picture runs
  inside its own nested KWin there.
- **Steam**, the native package, for Steam games (Flatpak Steam isn't
  supported yet).
- **gamescope**, from your distribution. Janus doesn't bundle it because it
  depends on the system's graphics stack:

  | Distribution | Command |
  |---|---|
  | Arch / Manjaro / EndeavourOS | `sudo pacman -S gamescope` |
  | Fedora | `sudo dnf install gamescope` |
  | openSUSE | `sudo zypper install gamescope` |
  | Ubuntu / Kubuntu 26.04+ | `sudo apt install gamescope` (multiverse) |
  | Debian 13 | `sudo apt install -t trixie-backports gamescope` (contrib) |
  | SteamOS, Bazzite | already installed |

  When it's missing, the installer and both UIs offer to install it for you:
  your system asks for your password, then its package manager runs. On
  SteamOS, Bazzite and Ubuntu before 26.04 they only tell you what to do.
- **Permission to make virtual controllers** (`/dev/uinput`). Steam's
  controller rules normally give it; when they don't, Janus offers to fix that
  the same way.
- **Python 3.10 or newer** (already installed on most systems).
- Recommended for Steam games: the **Steam Linux Runtimes** (Steam → Library,
  show Tools: scout, sniper and the one your Proton uses). Steam installs most
  of them the first time a game needs one; Janus warns before launching a game
  whose runtime is missing.
- A **handler** for the game (see [Handlers](#handlers)).

## Install

Download the latest release from <https://janus-split-screen.org>.

- **Any distribution:** unzip `janus-split-screen-<version>.zip` and run
  `install.sh` (double-click it, or `bash install.sh`). It installs for your
  user only (`~/.local/opt/janus`, no root, Qt and SDL2 included), adds "Janus Split
  Screen" and "Janus Big Picture" to the application menu along with the
  commands `janus`, `janus-bigpicture`, `janus-cli` and `janus-steam-shortcut`,
  and offers to add Big Picture to Steam.
- **Debian / Ubuntu:** `sudo apt install ./janus-split-screen_<version>_amd64.deb`

To uninstall, run `~/.local/opt/janus/uninstall.sh`. It asks whether to keep
your settings, profiles, saves and handlers.

**Updates:** both apps tell you when a newer Janus is released (they ask
GitHub for the latest release at most once a day). Install the new version
over the old one the same way; your settings, profiles, saves and handlers are
kept. To turn the check off, set `JANUS_NO_UPDATE_CHECK=1`.

## Usage

**Big Picture** (`janus-bigpicture`, or from Steam after `janus-steam-shortcut`):
fullscreen, made for the couch and driven entirely by controller (mouse and
keyboard work too). Pick a game, every player presses **A** to join, choose
the layout and who's playing, then press **Start**. **Y** on the games screen
gets handlers from the hub.

**Desktop GUI** (`janus`): pick a game, split each monitor into slots, drag the
controllers onto the slots and click Launch. All settings are here, including
each game's handler options.

**Command line** (`janus-cli`):

```bash
janus-cli list                                         # connected controllers and their numbers
janus-cli hub get --all                                # handlers for every game in your Steam library
janus-cli hub get minecraft                            # a game from outside Steam, by its Janus id
janus-cli setup minecraft                              # download and set it up
janus-cli steam-split 105600 \
    --tile 0:0,0,1920,2160 --tile 1:1920,0,1920,2160    # two tiles, controllers 0 and 1
janus-cli steam-split minecraft --tile 0:0,0,1920,2160@Alice --tile 1:1920,0,1920,2160@Bob
janus-cli profiles list                                # who's who (see below)
```

Games are named by their Steam appid (`105600` is Terraria) or, for games
outside Steam, by their Janus id (`minecraft`).

**While playing:**

- **Hold Start** on a free controller to join a running game (if the game
  allows it). When a player leaves, the other windows grow to fill the space.
- **Start** on a playing controller brings the game windows back to the front
  after an accidental Alt+Tab.
- **L3 + R3** opens an on-screen keyboard (if it's enabled for the session).
- **Hold Start + Select** (Back / View) on a playing controller to quit: after
  half a second a "keep holding" bar appears, and when it fills (5 more seconds)
  all games stop. Let go before then to carry on playing.
- **Alt+1** releases the mouse from a game window; **Alt+2** stops all games.

## Controllers

By default Janus reads every controller itself and gives each game copy one
virtual Xbox 360 pad, so a game can't see anyone else's controller. For a
Steam game, its Steam setting must then be **Disable Steam Input** (game
Properties → Controller). Janus checks this before launching and offers to
change it for you: Steam closes and starts again for that. It can't while a
game runs in Steam, or when Janus itself was started from Steam; then it tells
you what to change.

Some Steam games need Steam's own controller handling instead. Choose **Steam
Input** in the game's settings (Big Picture: **Y** → Controllers) and set the
game to **Enable Steam Input** in Steam.

A controller Janus doesn't recognise can be set up in Big Picture: **Start** →
Settings → "Set up a controller…".

## Handlers

Each game needs a small JavaScript **handler** that tells Janus about it:
launch options, how its copies connect to each other, where it keeps its
saves, how to fit its resolution to the window, and so on. For a game outside
Steam, the handler also downloads and sets up the game (Minecraft's sets up
Prism Launcher with a controller mod). Handlers come from the **handler hub**
at <https://janus-split-screen.org> (Big Picture: **Y**; desktop GUI: "Get
handlers…"; `janus-cli hub`). At startup Janus offers new handlers for games
you own (each one once), and tells you when a handler has an
update.

<p align="center">
  <img src="https://janus-split-screen.org/static/img/docs/bigpicture-hub.webp" width="49%" alt="Getting handlers from the hub in Big Picture">
  <img src="https://janus-split-screen.org/static/img/docs/bigpicture-details.webp" width="49%" alt="Details of the Minecraft handler, with a QR code of its hub page">
</p>

You can write your own in **`~/.config/janus/games/`** (`<game-name>.js`, with
a `Game.appid = <appid>;` line for a Steam game, or `Game.id = "<id>";` for
any other) and share it on the hub.
[SCRIPTING.md](SCRIPTING.md) is the reference, and
[AGENTS_WRITE_HANDLERS.md](AGENTS_WRITE_HANDLERS.md) walks through writing one
(for people and AI agents alike).

## Player profiles

A profile is a person, not a player number: a name, an identity for the game's
multiplayer, and their own saves for each game. Player 1 is you by default
(your Steam account, or the game's own account outside Steam) and plays on
your real saves. Other players get their own isolated saves, the same ones
every time, whatever number they play as. Choose who's playing with **X** in
Big Picture, right-click a slot in the desktop GUI, or add `@NAME` to a
`--tile`.

## Troubleshooting

- `janus-cli diagnose` shows how Janus sees your Steam install and runtimes.
- Low on disk space: `janus-cli shader-cache` lists every game's shader caches
  and how much clearing them frees; `--clear` deletes them (GUI: Settings,
  Storage tab). Games rebuild them on their next start; running games and
  games Steam is updating are left alone.
- Turn on verbose logging (GUI setting, or `-v`). Each game copy then logs to
  `~/.local/share/janus/logs/<game>/`.
- `JANUS_NO_HOOK=1` launches as usual but without the controller hook, to
  find out whether the hook is what breaks a game.

## How it works

Each game copy runs in its own gamescope window, placed by KWin window rules,
with its own Wine prefix and home directory where needed. Controllers go
through Janus's input daemon, which turns each player's pad into a virtual Xbox
pad. Every copy runs in a private `/dev` that contains only its own pad.
An `LD_PRELOAD` hook library (`src/hook/janus_hook.c`) also filters controllers
at every layer a game reads them from (SDL2, SDL3, evdev, hidraw and Steam
Input) and, for Steam games that need it, redirects Steam's API to Goldberg.

## Building from source

```bash
scripts/compile_hooks.sh      # build/libjanus64.so + libjanus32.so (32-bit: sudo apt install gcc-multilib)
scripts/check_gui_deps.sh     # what's missing, and how to install it
scripts/package.py            # build the release zip + .deb into dist/
```

Run the source tree with `scripts/run_gui.sh`, `scripts/run_bigpicture.sh` and
`scripts/run_cli.sh`.

## Licence

Janus is free software, licensed under **GPL-3.0-or-later** ([LICENSE](LICENSE)).
Bundled third-party components (Goldberg/gbe_fork, Steamless, BepInEx, UE4SS,
QuickJS, Qt in the zip, ...) keep their own licences, listed in
[LICENSES/README.md](LICENSES/README.md).

Steamless removes Valve's SteamStub DRM and Goldberg emulates Steam. Use them
only with games you own, for local co-op.

## Support

Janus is made by [ilyaki](https://github.com/ilyaki). If you enjoy it, you can
support its development on [Ko-fi](https://ko-fi.com/ilyaki).
