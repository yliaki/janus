import QtQuick

// Several handlers at once, before they're installed (backend.hub.batch):
// grouped into games that are ready to play once their handler is here and
// games that must be installed in Steam first (or "Updates"), one line each.
// A gets them all, B cancels, ▲▼ scrolls.
HubBox {
    id: root
    readonly property var hub: backend.hub
    readonly property var batch: hub.batch
    readonly property bool updating: !!batch && batch.groups.length > 0
                                     && batch.groups[0].label.indexOf("Updates") === 0

    visible: !!batch
    tall: true
    boxWidth: Theme.px(1000)
    title: batch ? batch.title : ""
    status: "Handlers are scripts that run with access to your files and programs. "
            + "Anyone can read each one's source on " + hub.hubUrl.replace(/^https?:\/\//, "") + "."
    statusColor: Theme.warning
    onBackdropClicked: hub.back()

    function handle(btn, js) {
        switch (btn) {
        case "a": hub.accept(); break
        case "b": hub.back(); break
        case "down": case "up": {
            const step = (btn === "down" ? 1 : -1) * Theme.px(120)
            view.contentY = Math.max(0, Math.min(view.contentHeight - view.height, view.contentY + step))
            break
        }
        }
    }

    Flickable {
        id: view
        anchors.fill: parent
        clip: true
        contentHeight: groups.implicitHeight
        onVisibleChanged: contentY = 0

        Column {
            id: groups
            width: view.width
            spacing: Theme.px(22)
            Repeater {
                model: root.batch ? root.batch.groups : []
                delegate: Column {
                    id: group
                    required property var modelData
                    width: groups.width
                    spacing: Theme.px(6)
                    Text {
                        text: group.modelData.label
                        color: Theme.text
                        font.pixelSize: Theme.px(22)
                        font.bold: true
                    }
                    Text {
                        visible: text !== ""
                        width: parent.width
                        wrapMode: Text.Wrap
                        text: group.modelData.note
                        color: Theme.dim
                        font.pixelSize: Theme.px(18)
                        bottomPadding: Theme.px(4)
                    }
                    // Two columns of names: a long list stays short.
                    Grid {
                        width: parent.width
                        columns: 2
                        columnSpacing: Theme.px(24)
                        rowSpacing: Theme.px(4)
                        Repeater {
                            model: group.modelData.items
                            delegate: Row {
                                id: item
                                required property var modelData
                                width: (groups.width - Theme.px(24)) / 2
                                spacing: Theme.px(12)
                                Text {
                                    width: parent.width - ver.width - parent.spacing
                                    elide: Text.ElideRight
                                    text: "•  " + item.modelData.name
                                    color: Theme.text
                                    font.pixelSize: Theme.px(20)
                                }
                                Text {
                                    id: ver
                                    text: !item.modelData.version ? ""
                                          : item.modelData.have > 0 ? "v" + item.modelData.have + " → v" + item.modelData.version
                                          : "v" + item.modelData.version
                                    color: Theme.dim
                                    font.pixelSize: Theme.px(18)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    hints: [
        ButtonHint { btn: "a"; label: root.updating ? "Update all" : "Get all " + (root.batch ? root.batch.count : "") },
        ButtonHint { btn: "updown"; label: "Scroll"; visible: !inputMode.mouse && view.contentHeight > view.height },
        ButtonHint { btn: "b"; label: "Cancel" }
    ]
}
