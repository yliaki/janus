import QtQuick

// The frame every handler-hub popup shares (HubLayer.qml): a dimmed backdrop
// (a click on it = B), a box with a title, the popup's own content, a status
// line and a row of button hints. `tall` boxes fill the screen's height (lists);
// the others fit their content, which scrolls (show(item), scrollBy()) when the
// screen is too short for it.
Rectangle {
    id: root
    property string title: ""
    property string subtitle: ""
    property color accent: Theme.accent
    property bool tall: false
    property real boxWidth: Theme.px(1100)
    property string status: ""
    property color statusColor: Theme.dim
    default property alias content: body.data
    property alias hints: hintRow.data
    readonly property alias body: body
    signal backdropClicked()

    function show(item) { bodyArea.show(item) }
    function scrollBy(d) { bodyArea.scrollBy(d) }
    function toTop() { bodyArea.toTop() }
    readonly property bool scrolls: bodyArea.scrolls

    color: "#d8000000"
    visible: false

    MouseArea {
        anchors.fill: parent
        onClicked: root.backdropClicked()
    }

    Rectangle {
        id: box
        anchors.centerIn: parent
        width: Math.min(parent.width - Theme.px(120), root.boxWidth)
        // Everything but the content: title, status, hints and the gaps.
        readonly property real frame: titleRow.height + (statusText.visible ? statusText.implicitHeight : 0)
                                      + hintRow.height + Theme.px(32 * 2 + 20 * 3)
        height: root.tall ? parent.height - Theme.px(140) : frame + bodyArea.height
        radius: Theme.px(16)
        color: Theme.panel
        border.color: root.accent
        border.width: Theme.px(2)
        clip: true
        MouseArea { anchors.fill: parent }    // clicks in the box stay in it

        Row {
            id: titleRow
            anchors { left: parent.left; right: parent.right; top: parent.top; margins: Theme.px(32) }
            spacing: Theme.px(20)
            Text {
                id: titleText
                text: root.title
                color: Theme.text
                font.pixelSize: Theme.px(32)
                font.bold: true
                width: Math.min(implicitWidth, titleRow.width)
                elide: Text.ElideRight
            }
            Text {
                anchors.baseline: titleText.baseline
                visible: text !== ""
                text: root.subtitle
                color: Theme.dim
                font.pixelSize: Theme.px(20)
            }
        }

        ScrollArea {
            id: bodyArea
            anchors {
                left: parent.left; right: parent.right; top: titleRow.bottom
                leftMargin: Theme.px(32); rightMargin: Theme.px(32); topMargin: Theme.px(20)
            }
            fill: root.tall         // tall content (lists) scrolls itself
            maxHeight: root.tall ? (statusText.visible ? statusText.y : hintRow.y) - y - Theme.px(20)
                                 : root.height - Theme.px(140) - box.frame
            Item {
                id: body
                width: bodyArea.width
                height: root.tall ? bodyArea.height : childrenRect.height
            }
        }

        Text {
            id: statusText
            anchors { left: parent.left; right: parent.right; bottom: hintRow.top; margins: Theme.px(32); bottomMargin: Theme.px(20) }
            visible: text !== ""
            wrapMode: Text.Wrap
            text: root.status
            color: root.statusColor
            font.pixelSize: Theme.px(19)
        }

        Flow {      // wraps rather than run past the box
            id: hintRow
            anchors { left: parent.left; right: parent.right; bottom: parent.bottom; margins: Theme.px(32) }
            spacing: Theme.px(36)
        }
    }
}
