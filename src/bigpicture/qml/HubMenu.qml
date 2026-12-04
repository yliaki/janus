import QtQuick

// Y on the games screen: what to get from the handler hub. Each row says
// what it does; the counts come from the hub's list (backend.hub.counts).
// "Browse" and "Search" open HubBrowse over this menu; the others ask first
// in a HubBatch popup.
HubBox {
    id: root
    signal browse(bool search)

    readonly property var hub: backend.hub
    readonly property bool counting: hub.loading
    property int cur: 0

    title: "Handlers"
    subtitle: "from the Janus handler hub"
    boxWidth: Theme.px(1000)
    status: hub.error !== "" ? "Can't reach the handler hub: " + hub.error : hub.notice
    statusColor: hub.error !== "" ? Theme.danger : Theme.dim
    onBackdropClicked: close()

    function countText(n) {
        return counting ? "…" : n > 0 ? n + " to get" : "none to get"
    }

    readonly property var items: [
        { key: "installed", label: "Get handlers for my installed games",
          badge: countText(hub.counts.installed), hot: hub.counts.installed > 0,
          desc: "The Steam games installed on this computer that have a handler on the hub." },
        { key: "owned", label: "Get handlers for all the games I own",
          badge: countText(hub.counts.owned), hot: false,
          desc: "Also the games in your Steam library that aren't installed, so they're "
                + "ready as soon as you install them." },
        { key: "updates", label: "Update my handlers",
          badge: hub.updateCount > 0 ? hub.updateCount + " new" : "up to date", hot: hub.updateCount > 0,
          desc: "Get the newest version of every handler you have." },
        { key: "browse", label: "Browse the handler hub",
          badge: "", hot: false,
          desc: "Every game with a handler, including games from outside Steam such as Minecraft." },
        { key: "search", label: "Search the handler hub…",
          badge: "", hot: false,
          desc: "Find a game by its name." }
    ]

    function open() {
        cur = 0
        visible = true
        hub.openMenu()
    }

    // Keep the chosen row in view on a short screen.
    onCurChanged: Qt.callLater(() => root.show(menuRows.itemAt(cur)))

    function close() { visible = false }

    function choose() {
        if (hub.busy !== "") return
        switch (items[cur].key) {
        case "installed": hub.askGet("installed"); break
        case "owned": hub.askGet("owned"); break
        case "updates": hub.askUpdates(); break
        case "browse": root.browse(false); break
        case "search": root.browse(true); break
        }
    }

    function handle(btn, js) {
        switch (btn) {
        case "up": cur = Math.max(0, cur - 1); break
        case "down": cur = Math.min(items.length - 1, cur + 1); break
        case "a": choose(); break
        case "x": root.browse(true); break
        case "b": case "y": close(); break
        }
    }

    Column {
        width: parent.width
        spacing: Theme.px(8)
        Repeater {
            id: menuRows
            model: root.items
            delegate: Rectangle {
                id: row
                required property var modelData
                required property int index
                readonly property bool sel: index === root.cur
                width: parent.width
                height: rowCol.implicitHeight + Theme.px(24)
                radius: Theme.px(10)
                color: sel ? Theme.panel2 : "transparent"
                border.color: sel ? Theme.accent : "transparent"
                border.width: Theme.px(2)

                MouseArea {
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    onPositionChanged: if (inputMode.mouse) root.cur = row.index
                    onClicked: {
                        root.cur = row.index
                        root.choose()
                    }
                }

                Column {
                    id: rowCol
                    anchors { left: parent.left; right: badge.left; leftMargin: Theme.px(20); rightMargin: Theme.px(16)
                              verticalCenter: parent.verticalCenter }
                    spacing: Theme.px(4)
                    Text {
                        width: parent.width
                        elide: Text.ElideRight
                        text: row.modelData.label
                        color: Theme.text
                        font.pixelSize: Theme.px(24)
                        font.bold: true
                    }
                    Text {
                        width: parent.width
                        wrapMode: Text.Wrap
                        text: row.modelData.desc
                        color: Theme.dim
                        font.pixelSize: Theme.px(18)
                    }
                }
                Text {
                    id: badge
                    anchors { right: parent.right; rightMargin: Theme.px(20); verticalCenter: parent.verticalCenter }
                    text: row.modelData.badge
                    color: row.modelData.hot ? Theme.warning : Theme.dim
                    font.pixelSize: Theme.px(20)
                    font.bold: row.modelData.hot
                }
            }
        }
    }

    hints: [
        ButtonHint { btn: "updown"; label: "Choose" },
        ButtonHint { btn: "a"; label: "Select"; padOnly: true },
        ButtonHint { btn: "x"; label: "Search"; padOnly: true },
        ButtonHint { btn: "b"; label: "Close" }
    ]
}
