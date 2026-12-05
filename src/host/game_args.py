"""Game arguments: keep a handler's renderer choice from clashing with saved ones.

A handler that picks the renderer in play() (an option such as RV There Yet?'s
"Renderer") appends e.g. -dx12. Game args saved by an older Janus or handler
(the desktop GUI keeps them as a user override, e.g. "-dx11 -ResX=%WIDTH% ...")
still come first on the command line, and an engine given two renderers
refuses to start: Unreal Engine shows "-d3d12/dx12, -d3d11/dx11, -vulkan ...
are mutually exclusive". So when the handler's own args name a renderer, any
other renderer flag already on the command line is dropped: the handler's
choice (its option) wins.
"""

from typing import List, Tuple

# Flags of which a game takes only one (compared case-insensitively).
RENDERER_GROUPS = (
    # Unreal Engine (also -d3d11/-d3d12 spellings).
    frozenset({'-dx11', '-dx12', '-d3d11', '-d3d12', '-vulkan', '-opengl', '-opengl4'}),
    # Unity.
    frozenset({'-force-d3d11', '-force-d3d11-singlethreaded', '-force-d3d11-no-singlethreaded',
               '-force-d3d12', '-force-vulkan', '-force-glcore', '-force-gles',
               '-force-opengl'}),
)


def _group(arg: str):
    a = arg.lower()
    for g in RENDERER_GROUPS:
        if a in g:
            return g
    return None


def drop_conflicting(cmd: List[str], handler_args: List[str]) -> Tuple[List[str], List[str]]:
    """*cmd* without the renderer flags that clash with one in
    *handler_args* (the args play() appends), and the dropped flags. A flag
    the handler passes itself is kept (only other members of its group go)."""
    chosen = {}
    for a in handler_args:
        g = _group(a)
        if g is not None:
            chosen.setdefault(g, set()).add(a.lower())
    if not chosen:
        return list(cmd), []
    out, dropped = [], []
    for a in cmd:
        g = _group(a)
        if g is not None and g in chosen and a.lower() not in chosen[g]:
            dropped.append(a)
            continue
        out.append(a)
    return out, dropped
