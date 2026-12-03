import QtQuick

// Everything the handler hub shows in Big Picture, as separate popups that
// stack (backend.hub holds their state):
//   HubMenu     Y on the games screen: get handlers for my installed / owned
//               games, update them, browse or search the hub
//   HubBrowse   the hub's games (over the menu)
//   HubDetails  one game's handler (over the list, or straight from a
//               "Get handler" card); its remove question on top
//   HubBatch    several handlers at once
//   HubResult   what happened
//   busy box    while the hub is asked (not for list reloads)
// Buttons go to the topmost one; B on it goes back to the one below.
Item {
    id: root
    signal keysReleased()       // the search box gave the keyboard back

    readonly property var hub: backend.hub
    readonly property bool active: menu.visible || browse.visible || details.visible
                                   || batch.visible || result.visible || busyBox.visible

    function openMenu() { menu.open() }

    // A "Get handler" card: only that game's details; B returns to the games.
    function openFor(appid, name) { hub.askFor(appid, name) }

    function handle(btn, js) {
        if (busyBox.visible) return
        if (result.visible) result.handle(btn, js)
        else if (details.visible) details.handle(btn, js)
        else if (batch.visible) batch.handle(btn, js)
        else if (browse.visible) browse.handle(btn, js)
        else if (menu.visible) menu.handle(btn, js)
    }

    HubMenu {
        id: menu
        anchors.fill: parent
        onBrowse: (search) => browse.open(search)
    }

    HubBrowse {
        id: browse
        anchors.fill: parent
        onKeysReleased: root.keysReleased()
    }

    HubBatch {
        id: batch
        anchors.fill: parent
    }

    HubDetails {
        id: details
        anchors.fill: parent
    }

    HubResult {
        id: result
        anchors.fill: parent
    }

    HubBox {
        id: busyBox
        anchors.fill: parent
        visible: root.hub.busy !== ""
        boxWidth: Theme.px(560)
        title: root.hub.busy
        Text {
            width: parent.width
            text: "Talking to the handler hub…"
            color: Theme.dim
            font.pixelSize: Theme.px(20)
        }
    }
}
