"""Preset management - per-game configs as JSON."""

import json
from pathlib import Path
from .config import SessionConfig

CONFIG_DIR = Path.home() / '.config' / 'janus'
GAME_DIR = CONFIG_DIR / 'games'


class PresetManager:
    def __init__(self):
        GAME_DIR.mkdir(parents=True, exist_ok=True)

    # --- Per-game configs ---

    def save_game(self, appid: int, config: SessionConfig):
        path = GAME_DIR / f'{appid}.json'
        path.write_text(json.dumps(config.to_dict(), indent=2))

    def load_game(self, appid: int) -> SessionConfig | None:
        path = GAME_DIR / f'{appid}.json'
        if not path.exists():
            return None
        data = json.loads(path.read_text())
        return SessionConfig.from_dict(data)

    def game_has_config(self, appid: int) -> bool:
        return (GAME_DIR / f'{appid}.json').exists()

    def list_games(self) -> list[dict]:
        """Return list of {appid, name} for all configured games."""
        games = []
        for path in sorted(GAME_DIR.glob('*.json')):
            try:
                data = json.loads(path.read_text())
                appid = data.get('appid') or int(path.stem)
                name = data.get('game_name') or f'App {appid}'
                games.append({'appid': appid, 'name': name})
            except (json.JSONDecodeError, ValueError):
                continue
        return games

    @staticmethod
    def handler_games() -> list[dict]:
        """{appid, name} of the games Janus can play right now: installed
        Steam games with a handler, and non-Steam games (Janus sets those up
        itself). Listed with the configured games, so handlers got from the
        hub show up without "+ Add"."""
        import scripting
        import steam
        handled: dict = {}
        for d in scripting._handler_dirs():
            for p in scripting._handler_files(d):
                a = scripting.handler_appid(p)
                if a is not None:
                    handled.setdefault(a, p)
        try:
            installed = steam.get_installed_games()
        except (FileNotFoundError, OSError):
            installed = []
        games = [{'appid': g['appid'], 'name': g['name']}
                 for g in installed if g['appid'] in handled]
        games += [{'appid': gid, 'name': scripting.handler_name(p) or gid}
                  for gid, p in scripting.non_steam_handlers().items()]
        return games

    def delete_game(self, appid: int):
        """Delete a game's config file."""
        path = GAME_DIR / f'{appid}.json'
        if path.exists():
            path.unlink()

