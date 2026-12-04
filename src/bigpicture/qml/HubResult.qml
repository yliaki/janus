import QtQuick

// What an install / removal / lookup did, or why it couldn't
// (backend.hub.result): a title, a sentence and groups of game names
// ("Ready to play", "Install these in Steam to play them", …). Any of
// A / B / Start closes it.
HubBox {
    id: root
    readonly property var hub: backend.hub
    readonly property var res: hub.result

    visible: !!res
    boxWidth: Theme.px(860)
    accent: res && res.error ? Theme.danger : Theme.accent
    title: res ? res.title : ""
    onBackdropClicked: hub.dismissResult()
    onResChanged: toTop()

    function handle(btn, js) {
        if (btn === "a" || btn === "b" || btn === "start") hub.dismissResult()
        else if (btn === "up" || btn === "down") scrollBy((btn === "down" ? 1 : -1) * Theme.px(120))
    }

    Column {
        width: parent.width
        spacing: Theme.px(16)
        Text {
            visible: text !== ""
            width: parent.width
            wrapMode: Text.Wrap
            text: root.res ? root.res.text : ""
            color: Theme.text
            font.pixelSize: Theme.px(22)
        }
        Repeater {
            model: root.res ? root.res.groups : []
            delegate: Column {
                required property var modelData
                width: parent.width
                spacing: Theme.px(4)
                Text {
                    text: modelData.label + " (" + modelData.names.length + ")"
                    color: Theme.dim
                    font.pixelSize: Theme.px(19)
                    font.bold: true
                }
                Text {
                    width: parent.width
                    wrapMode: Text.Wrap
                    text: modelData.names.join(", ")
                    color: Theme.text
                    font.pixelSize: Theme.px(20)
                }
            }
        }
    }

    hints: [
        ButtonHint { btn: "a"; label: "OK" },
        ButtonHint { btn: "updown"; label: "Scroll"; visible: root.scrolls && !inputMode.mouse }
    ]
}
