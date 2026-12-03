import QtQuick

// One game's handler before it's installed (backend.hub.details): cover, a QR
// code of its hub page (the source, readable on a phone), notes, recent
// changes and contributors. A installs / updates / reinstalls, X asks to
// remove a handler the hub installed (its own small popup on top), B goes
// back to whatever opened it (the hub list, or the games screen).
Item {
    id: root
    readonly property var hub: backend.hub
    readonly property var one: hub.details
    visible: !!one

    function actionText() {
        if (!one) return ""
        return one.have === 0 ? "Get handler"
             : one.have < one.version ? "Update to v" + one.version : "Reinstall"
    }

    function handle(btn, js) {
        if (hub.removing) {
            if (btn === "a") hub.accept()
            else if (btn === "b") hub.back()
            return
        }
        switch (btn) {
        case "a": hub.accept(); break
        case "x": hub.askRemove(); break
        case "b": hub.back(); break
        case "down": case "up": {           // scroll long notes
            const step = (btn === "down" ? 1 : -1) * Theme.px(120)
            view.contentY = Math.max(0, Math.min(view.contentHeight - view.height, view.contentY + step))
            break
        }
        }
    }

    HubBox {
        anchors.fill: parent
        visible: true
        tall: true
        title: !root.one ? ""
               : root.one.have === 0 ? root.one.name
               : root.one.have < root.one.version ? root.one.name + ": update"
               : root.one.name
        subtitle: !root.one ? ""
                  : root.one.have === 0 ? "handler from the hub"
                  : "you have handler v" + root.one.have
        onBackdropClicked: root.hub.back()

        Flickable {
            id: view
            anchors.fill: parent
            clip: true
            contentHeight: content.implicitHeight
            Connections {
                target: root
                function onOneChanged() { view.contentY = 0 }
            }

            Row {
                id: content
                width: view.width
                spacing: Theme.px(28)
                Column {
                    id: side
                    width: Math.min(Theme.px(300), parent.width * 0.34)
                    spacing: Theme.px(12)
                    Image {
                        width: parent.width
                        height: status === Image.Ready ? width * implicitHeight / Math.max(1, implicitWidth) : 0
                        source: root.one ? root.one.cover : ""
                        fillMode: Image.PreserveAspectFit
                        asynchronous: true
                    }
                    Rectangle {
                        visible: qr.status === Image.Ready
                        width: Theme.px(176); height: width
                        color: "white"
                        radius: Theme.px(8)
                        Image {
                            id: qr
                            anchors.fill: parent
                            anchors.margins: Theme.px(6)
                            source: root.one ? root.one.qr : ""
                            smooth: false
                            asynchronous: true
                        }
                    }
                    Text {
                        width: parent.width
                        wrapMode: Text.Wrap
                        text: (qr.status === Image.Ready ? "Scan to read the handler's source on your phone:\n"
                                                         : "Read the handler's source: ")
                              + (root.one ? root.one.url : "")
                        color: Theme.dim
                        font.pixelSize: Theme.px(16)
                    }
                }
                Column {
                    width: parent.width - side.width - parent.spacing
                    spacing: Theme.px(10)
                    Text {
                        width: parent.width
                        wrapMode: Text.Wrap
                        text: !root.one ? ""
                              : "Version " + root.one.version + " by " + root.one.uploader
                                + (root.one.contributors.length > 1
                                   ? "  ·  contributors: " + root.one.contributors.join(", ") : "")
                        color: Theme.text
                        font.pixelSize: Theme.px(21)
                    }
                    Text {
                        width: parent.width
                        wrapMode: Text.Wrap
                        visible: text !== ""
                        text: !root.one ? ""
                              : root.one.where === "library"
                              ? "You own this game but it isn't installed. Install it in Steam to play it."
                              : root.one.where === "store"
                              ? "This game isn't in your Steam library."
                              : ""
                        color: Theme.warning
                        font.pixelSize: Theme.px(19)
                    }
                    Text {
                        width: parent.width
                        wrapMode: Text.Wrap
                        visible: !!root.one && root.one.needs !== ""
                        text: !root.one ? ""
                              : "Version " + root.one.latest + " needs Janus " + root.one.needs
                                + " or newer, so this is the newest version this Janus can run."
                        color: Theme.warning
                        font.pixelSize: Theme.px(18)
                    }
                    Text {
                        width: parent.width
                        wrapMode: Text.Wrap
                        visible: text !== ""
                        text: root.one ? root.one.description : ""
                        color: Theme.text
                        font.pixelSize: Theme.px(19)
                    }
                    Text {
                        text: "Changes"
                        color: Theme.dim
                        font.pixelSize: Theme.px(17)
                        font.bold: true
                        topPadding: Theme.px(6)
                    }
                    Repeater {
                        model: root.one ? root.one.history : []
                        delegate: Text {
                            required property var modelData
                            width: parent.width
                            wrapMode: Text.Wrap
                            maximumLineCount: 3
                            elide: Text.ElideRight
                            text: "v" + modelData.number + "  " + modelData.date + "  "
                                  + (modelData.changelog !== "" ? modelData.changelog : "(no notes)")
                                  + (modelData.needs !== "" ? "  — needs Janus " + modelData.needs : "")
                            color: Theme.dim
                            font.pixelSize: Theme.px(17)
                        }
                    }
                    Text {
                        width: parent.width
                        topPadding: Theme.px(10)
                        wrapMode: Text.Wrap
                        text: "Handlers are scripts that run with access to your files and programs. "
                              + "Anyone can read their source on the hub page."
                        color: Theme.warning
                        font.pixelSize: Theme.px(18)
                    }
                }
            }
        }

        hints: [
            ButtonHint { btn: "a"; label: root.actionText() },
            ButtonHint { btn: "x"; label: "Remove handler"; visible: !!root.one && root.one.have > 0 },
            ButtonHint { btn: "b"; label: "Back" }
        ]
    }

    // Removing it: a separate question on top of the details.
    HubBox {
        anchors.fill: parent
        visible: root.hub.removing
        boxWidth: Theme.px(760)
        accent: Theme.warning
        title: root.one ? "Remove the " + root.one.name + " handler?" : ""
        onBackdropClicked: root.hub.back()
        Text {
            width: parent.width
            wrapMode: Text.Wrap
            text: !root.one ? ""
                  : "Janus can't play " + root.one.name + " without a handler. You can get it again "
                    + "from the handler hub at any time. The game's settings and the players' "
                    + "saves are kept."
            color: Theme.text
            font.pixelSize: Theme.px(21)
        }
        hints: [
            ButtonHint { btn: "a"; label: "Remove" },
            ButtonHint { btn: "b"; label: "Keep it" }
        ]
    }
}
