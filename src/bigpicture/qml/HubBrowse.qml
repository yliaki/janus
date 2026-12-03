import QtQuick

// The handler hub's games (from the Handlers menu): ▲▼ picks a game, A shows
// its handler (HubDetails), X searches on the on-screen keyboard (the list
// follows as you type; after Enter the first result is selected), LT/RT sorts
// (most installed first by default), Y shows only the games you own. B goes
// back to the menu; the search is forgotten.
HubBox {
    id: root
    signal keysReleased()       // text editing ended: keyboard back to the page

    readonly property var hub: backend.hub
    readonly property var rows: hub.rows
    property string queryBefore: ""     // restored when a search is cancelled
    property bool editing: false
    property int cur: 0

    title: "Handler hub"
    subtitle: hub.query !== "" ? "games matching \"" + hub.query + "\""
              : hub.mine ? "games you own" : "every game with a handler"
    tall: true
    status: hub.loading ? "Loading…"
            : hub.error !== "" ? "Can't reach the handler hub: " + hub.error : hub.notice
    statusColor: !hub.loading && hub.error !== "" ? Theme.danger : Theme.dim
    onBackdropClicked: handle("b", -1)

    function open(search) {
        editing = false
        cur = 0
        visible = true
        if (search) startEditing()
    }

    function close() {
        if (editing) stopEditing(false)
        visible = false
        hub.search("")
    }

    function startEditing() {
        editing = true
        queryBefore = hub.query
        editor.text = hub.query
        editor.cursorPosition = editor.text.length
        keyboard.reset()
        editor.forceActiveFocus()
    }

    function stopEditing(commit) {
        if (!editing) return
        editing = false
        keysReleased()
        liveSearch.stop()
        hub.search(commit ? editor.text : queryBefore)
        cur = 0
    }

    Timer {
        id: liveSearch
        interval: 350
        onTriggered: if (root.editing) root.hub.search(editor.text)
    }

    function typeText(t) {
        if (editor.selectedText.length > 0) editor.remove(editor.selectionStart, editor.selectionEnd)
        editor.insert(editor.cursorPosition, t)
    }

    function deleteBack() {
        if (editor.selectedText.length > 0) editor.remove(editor.selectionStart, editor.selectionEnd)
        else if (editor.cursorPosition > 0) editor.remove(editor.cursorPosition - 1, editor.cursorPosition)
    }

    function choose() {
        const r = rows[cur]
        if (r && hub.busy === "") hub.ask(r.id)
    }

    function statusText(r) {
        if (r.status === "current") return "Have v" + r.version
        if (r.status === "update") return "Update v" + r.version + " → v" + r.latest
        if (r.handler) return "Have your own"
        return "Get v" + r.latest
    }

    function whereText(r) {
        switch (r.where) {
        case "installed": return "Installed"
        case "library": return "Owned, not installed"
        case "store": return "Not owned"
        case "janus": return "Not a Steam game"
        }
        return ""
    }

    function installsText(n) {
        return (n >= 10000 ? Math.round(n / 1000) + "k" : n >= 1000 ? (n / 1000).toFixed(1) + "k" : n)
               + " ⤓"
    }

    function handle(btn, js) {
        if (editing) {
            if (btn === "start") stopEditing(true)
            else if (btn === "b") stopEditing(false)
            else keyboard.handle(btn)
            return
        }
        switch (btn) {
        case "up": cur = Math.max(0, cur - 1); break
        case "down": cur = Math.min(rows.length - 1, cur + 1); break
        case "a": choose(); break
        case "x": startEditing(); break
        case "y": hub.toggleMine(); cur = 0; break
        case "lt": hub.cycleSort(-1); break
        case "rt": hub.cycleSort(1); break
        case "b": close(); break
        }
    }

    // What the list shows: the search, the order, all games or yours.
    // Each is a button in mouse mode.
    component Chip: Rectangle {
        id: chip
        property string text
        property string btn
        height: Theme.px(44)
        width: chipText.implicitWidth + Theme.px(28)
        radius: Theme.px(22)
        color: chipArea.containsMouse ? Theme.panel2 : Theme.bg
        border.color: chipArea.containsMouse ? Theme.accent : Theme.line
        border.width: Theme.px(2)
        Text {
            id: chipText
            anchors.centerIn: parent
            text: chip.text
            color: Theme.text
            font.pixelSize: Theme.px(19)
        }
        MouseArea {
            id: chipArea
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: root.handle(chip.btn, -1)
        }
    }

    Row {
        id: chips
        visible: !root.editing
        width: parent.width
        spacing: Theme.px(14)
        Chip { btn: "x"; text: root.hub.query !== "" ? "Search: " + root.hub.query : "Search…" }
        Chip { btn: "rt"; text: "Sort: " + root.hub.sortLabel }
        Chip { btn: "y"; text: root.hub.mine ? "Showing: games I own" : "Showing: all games" }
    }

    // Typing a search.
    Column {
        id: editColumn
        visible: root.editing
        width: parent.width
        spacing: Theme.px(16)
        Rectangle {
            width: parent.width
            height: Theme.px(56)
            radius: Theme.px(8)
            color: Theme.bg
            border.color: Theme.accent
            border.width: Theme.px(2)
            TextInput {
                id: editor
                anchors { fill: parent; margins: Theme.px(14) }
                color: Theme.text
                font.pixelSize: Theme.px(22)
                clip: true
                maximumLength: 64
                verticalAlignment: TextInput.AlignVCenter
                Keys.onReturnPressed: root.stopEditing(true)
                Keys.onEnterPressed: root.stopEditing(true)
                Keys.onEscapePressed: root.stopEditing(false)
                onTextChanged: if (root.editing) liveSearch.restart()
            }
            Text {
                anchors { left: parent.left; leftMargin: Theme.px(14); verticalCenter: parent.verticalCenter }
                visible: editor.text === ""
                text: "Type a game's name"
                color: Theme.dim
                font.pixelSize: Theme.px(22)
            }
        }
        Keyboard {
            id: keyboard
            visible: !inputMode.mouse      // a physical keyboard types into the box
            width: parent.width
            height: implicitHeight
            onTyped: (t) => root.typeText(t)
            onBackspace: root.deleteBack()
            onCursorMove: (d) => editor.cursorPosition = Math.max(0, Math.min(editor.text.length, editor.cursorPosition + d))
            onDone: root.stopEditing(true)
        }
    }

    ListView {
        id: list
        anchors {
            left: parent.left; right: parent.right; bottom: parent.bottom
            top: root.editing ? editColumn.bottom : chips.bottom
            topMargin: Theme.px(16)
        }
        clip: true
        spacing: Theme.px(6)
        model: root.rows
        currentIndex: root.editing ? -1 : Math.min(root.cur, root.rows.length - 1)
        keyNavigationEnabled: false
        highlightRangeMode: ListView.ApplyRange
        preferredHighlightBegin: Theme.px(80)
        preferredHighlightEnd: height - Theme.px(80)
        highlightMoveDuration: 120

        delegate: Rectangle {
            id: row
            required property var modelData
            required property int index
            readonly property bool sel: ListView.isCurrentItem && !root.editing
            width: list.width
            height: Theme.px(60)
            radius: Theme.px(10)
            color: sel ? Theme.panel2 : "transparent"
            border.color: sel ? Theme.accent : "transparent"
            border.width: Theme.px(2)

            MouseArea {
                anchors.fill: parent
                enabled: !root.editing       // typing: the list only previews
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onPositionChanged: if (inputMode.mouse) root.cur = row.index
                onClicked: {
                    root.cur = row.index
                    root.choose()
                }
            }

            Text {
                anchors { left: parent.left; leftMargin: Theme.px(20); verticalCenter: parent.verticalCenter }
                width: parent.width * 0.45
                elide: Text.ElideRight
                text: row.modelData.name
                color: Theme.text
                font.pixelSize: Theme.px(24)
            }
            Row {
                anchors { right: parent.right; rightMargin: Theme.px(20); verticalCenter: parent.verticalCenter }
                spacing: Theme.px(24)
                Text {
                    text: root.whereText(row.modelData)
                    color: Theme.dim
                    font.pixelSize: Theme.px(19)
                }
                Text {
                    text: root.installsText(row.modelData.installs)
                    color: Theme.dim
                    font.pixelSize: Theme.px(19)
                    width: Theme.px(80)
                    horizontalAlignment: Text.AlignRight
                }
                Text {
                    text: root.statusText(row.modelData)
                    color: row.modelData.status === "update" ? Theme.warning
                           : row.modelData.status === "current" || row.modelData.handler ? Theme.dim : Theme.text
                    font.pixelSize: Theme.px(19)
                    font.bold: row.modelData.status !== "current" && !row.modelData.handler
                    width: Theme.px(210)
                    horizontalAlignment: Text.AlignRight
                }
            }
        }
    }

    Text {
        anchors.centerIn: list
        visible: !root.editing && !root.hub.loading && root.rows.length === 0 && root.hub.error === ""
        text: root.hub.query !== "" ? "No handler matches \"" + root.hub.query + "\"."
              : root.hub.mine ? "The hub has no handlers for games you own yet."
              : "The hub has no handlers yet."
        color: Theme.dim
        font.pixelSize: Theme.px(22)
    }

    hints: [
        ButtonHint { btn: "updown"; label: "Choose"; visible: !root.editing && !inputMode.mouse },
        ButtonHint { btn: "a"; label: root.editing ? "Type" : "See handler"; padOnly: true },
        ButtonHint { btn: "x"; label: root.editing ? "Delete" : "Search"; padOnly: true },
        ButtonHint { btn: "y"; label: root.editing ? "Shift" : root.hub.mine ? "Show all" : "Only games I own"; padOnly: true },
        ButtonHint { btn: "ltrt"; label: "Sort"; visible: !root.editing && !inputMode.mouse },
        ButtonHint { btn: "start"; label: "Search"; visible: root.editing; key: "Enter" },
        ButtonHint { btn: "b"; label: root.editing ? "Cancel" : "Back" }
    ]
}
