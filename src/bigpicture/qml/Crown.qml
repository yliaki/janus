import QtQuick

// A crown, drawn (no font has it everywhere): marks the host player.
Canvas {
    id: crown
    property color color: "#ffd23f"
    implicitWidth: 32
    implicitHeight: 24
    onColorChanged: requestPaint()
    onWidthChanged: requestPaint()
    onHeightChanged: requestPaint()
    onPaint: {
        const c = getContext("2d")
        const w = width, h = height
        c.reset()
        c.fillStyle = color
        c.beginPath()
        c.moveTo(0.04 * w, 0.30 * h)
        c.lineTo(0.28 * w, 0.58 * h)
        c.lineTo(0.50 * w, 0.08 * h)
        c.lineTo(0.72 * w, 0.58 * h)
        c.lineTo(0.96 * w, 0.30 * h)
        c.lineTo(0.86 * w, 0.82 * h)
        c.lineTo(0.14 * w, 0.82 * h)
        c.closePath()
        c.fill()
        c.fillRect(0.14 * w, 0.88 * h, 0.72 * w, 0.12 * h)
        const r = 0.07 * w
        for (const [x, y] of [[0.04, 0.30], [0.50, 0.08], [0.96, 0.30]]) {
            c.beginPath()
            c.arc(x * w, y * h, r, 0, 2 * Math.PI)
            c.fill()
        }
    }
}
