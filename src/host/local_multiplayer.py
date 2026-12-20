"""Game.localMultiplayer: games with their own split screen / local co-op.

Instead of one game copy per player, the session runs ONE copy (player 1's
profile) over the area of every player's tile, and gives it every player's
controller in player order: Janus input passes all their virtual pads into
its private /dev (and the hook's allowlist), so the game sees pad 1 = player
1, pad 2 = player 2, ... and splits the screen itself.
"""

from copy import copy
from typing import Dict, List, Optional, Sequence, Tuple


def bounding_tile(tiles: Sequence[Tuple[int, int, int, int]]) -> Tuple[int, int, int, int]:
    """(x, y, w, h) covering every (x, y, w, h) in *tiles*."""
    x0 = min(t[0] for t in tiles)
    y0 = min(t[1] for t in tiles)
    x1 = max(t[0] + t[2] for t in tiles)
    y1 = max(t[1] + t[3] for t in tiles)
    return x0, y0, x1 - x0, y1 - y0


def merged_nodes(order: Sequence[int], nodes: Optional[Dict[int, List[str]]]) -> Optional[List[str]]:
    """Every instance's device nodes, in player order; None without Janus input."""
    if nodes is None:
        return None
    out: List[str] = []
    for n in order:
        out += [d for d in nodes.get(n, []) if d not in out]
    return out


def spare_numbers(script, taken: Sequence[int], janus_input: bool) -> List[int]:
    """Game.localJoin: the player numbers still free in the one game, up to
    Game.maxPlayers (default 4, at most 4: the hook allows 8 device nodes).
    Each gets a virtual pad from the start, which a late joiner takes over."""
    if not janus_input or script is None or not script.get('localJoin'):
        return []
    try:
        most = min(4, int(script.get('maxPlayers') or 4))
    except (TypeError, ValueError):
        most = 4
    return [n for n in range(1, most + 1) if n not in taken]


def collapse(instances_config: list, input_nodes: Optional[Dict[int, List[str]]],
             spares: Sequence[int] = ()):
    """GUI sessions: InstanceConfig list -> ([one config over all tiles of
    player 1's monitor], input_nodes with that instance holding every pad,
    the *spares* last)."""
    first = instances_config[0]
    same = [c for c in instances_config
            if getattr(c, 'monitor_name', None) == getattr(first, 'monitor_name', None)]
    x, y, w, h = bounding_tile([(c.pos_x, c.pos_y, c.gamescope_width, c.gamescope_height)
                                for c in same])
    one = copy(first)
    one.pos_x, one.pos_y, one.gamescope_width, one.gamescope_height = x, y, w, h
    order = [c.instance_number for c in instances_config] + list(spares)
    if input_nodes is not None:
        input_nodes = dict(input_nodes)
        input_nodes[first.instance_number] = merged_nodes(order, input_nodes)
    print(f"[janus] Local multiplayer: one game for {len(instances_config)} players, "
          f"{w}x{h}+{x}+{y}, with every player's controller", flush=True)
    return [one], input_nodes
