package expo.modules.vbtvision

import android.graphics.Bitmap
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

data class CameraShiftResult(
  val dxPx: Double,
  val dyPx: Double,
  val confidence: Double,
)

/**
 * Estimates global background camera translation between consecutive frames using
 * downsampled border patches outside the center athlete region.
 */
class CameraMotionEstimator {
  private val gridW = 96
  private val gridH = 96
  private var prevLuma: IntArray? = null

  fun estimate(bitmap: Bitmap): CameraShiftResult {
    val small = Bitmap.createScaledBitmap(bitmap, gridW, gridH, true)
    val pixels = IntArray(gridW * gridH)
    small.getPixels(pixels, 0, gridW, 0, 0, gridW, gridH)
    if (small !== bitmap) small.recycle()

    val cur = IntArray(gridW * gridH)
    for (i in pixels.indices) {
      val c = pixels[i]
      val r = (c ushr 16) and 0xFF
      val g = (c ushr 8) and 0xFF
      val b = c and 0xFF
      cur[i] = (30 * r + 59 * g + 11 * b) / 100
    }

    val prev = prevLuma
    prevLuma = cur
    if (prev == null) return CameraShiftResult(0.0, 0.0, 0.0)

    // Compare border bands (top 14%, bottom 14%, left 14%, right 14%) across [-5..+5] small-grid px.
    val search = 5
    var bestSad = Long.MAX_VALUE
    var zeroSad = 0L
    var bestDx = 0
    var bestDy = 0
    var samples = 0

    for (dy in -search..search) {
      for (dx in -search..search) {
        var sad = 0L
        var cnt = 0
        for (y in search until (gridH - search) step 2) {
          val onVerticalBorder = y < (gridH * 0.16).toInt() || y > (gridH * 0.84).toInt()
          for (x in search until (gridW - search) step 2) {
            val onHorizontalBorder = x < (gridW * 0.16).toInt() || x > (gridW * 0.84).toInt()
            if (!onVerticalBorder && !onHorizontalBorder) continue
            val pVal = prev[y * gridW + x]
            val cVal = cur[(y + dy) * gridW + (x + dx)]
            sad += abs(cVal - pVal)
            cnt += 1
          }
        }
        if (dx == 0 && dy == 0) {
          zeroSad = sad
          samples = max(1, cnt)
        }
        if (sad < bestSad) {
          bestSad = sad
          bestDx = dx
          bestDy = dy
        }
      }
    }

    val scaleX = bitmap.width.toDouble() / gridW
    val scaleY = bitmap.height.toDouble() / gridH
    val meanErr = bestSad.toDouble() / max(1, samples)
    val conf = (1.0 - meanErr / 40.0).coerceIn(0.0, 1.0)
    // Suppress sub-pixel noise when zero shift is nearly identical to best shift.
    if (bestSad >= zeroSad * 0.92) {
      return CameraShiftResult(0.0, 0.0, conf)
    }
    return CameraShiftResult(bestDx * scaleX, bestDy * scaleY, conf)
  }
}
