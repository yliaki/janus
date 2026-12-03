import QtQuick

// The frame every handler-hub popup shares (HubLayer.qml): a dimmed backdrop
// (a click on it = B), a box with a title, the popup's own content, a status
// line and a row of button hints. `tall` boxes fill the screen's height (lists);
// the others fit their content.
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
        height: root.tall ? parent.height - Theme.px(140)
                          : Math.min(parent.height - Theme.px(140),
                                     titleRow.height + body.childrenRect.height
                                     + (statusText.visible ? statusText.implicitHeight : 0)
                                     + hintRow.height + Theme.px(32 * 2 + 20 * 3))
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

        Item {
            id: body
            anchors {
                left: parent.left; right: parent.right; top: titleRow.bottom
                leftMargin: Theme.px(32); rightMargin: Theme.px(32); topMargin: Theme.px(20)
            }
            height: root.tall ? (statusText.visible ? statusText.y : hintRow.y) - y - Theme.px(20)
                              : childrenRect.height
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

        Row {
            id: hintRow
            anchors { left: parent.left; bottom: parent.bottom; margins: Theme.px(32) }
            spacing: Theme.px(36)
        }
    }
}
