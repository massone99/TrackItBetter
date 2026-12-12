package expo.modules.vbtvision

import android.graphics.Bitmap
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

data class EquipmentMatch(
  val xNorm: Double,
  val yNorm: Double,
  val radiusNorm: Double,
  val confidence: Double,
  val source: String,
)

/**
 * Deterministic template-matching tracker for barbell end-caps, weight plates, or visual markers.
 * Tracks an initialized ROI across frames using normalized cross-correlation (NCC) with mild
 * template adaptation gated on high match confidence to avoid drift during occlusions.
 */
class EquipmentTracker(
  seedXNorm: Double,
  seedYNorm: Double,
  private val radiusNorm: Double,
  private val sourceKind: String,
) {
  private var template: FloatArray? = null
  private var patchSize = 25
  private var curXNorm = seedXNorm.coerceIn(0.02, 0.98)
  private var curYNorm = seedYNorm.coerceIn(0.02, 0.98)
  private var velXNorm = 0.0
  private var velYNorm = 0.0

  fun update(bitmap: Bitmap): EquipmentMatch {
    val w = bitmap.width
    val h = bitmap.height
    if (w < 32 || h < 32) {
      return EquipmentMatch(curXNorm, curYNorm, radiusNorm, 0.0, sourceKind)
    }

    if (template == null) {
      val radiusPx = max(10, (radiusNorm * min(w, h)).roundToInt().coerceAtMost(42))
      patchSize = (radiusPx * 2 + 1).coerceIn(17, 65)
      template = extractLumaPatch(bitmap, (curXNorm * w).roundToInt(), (curYNorm * h).roundToInt(), patchSize)
      return EquipmentMatch(curXNorm, curYNorm, radiusNorm, 0.98, sourceKind)
    }

    val tpl = template!!
    val half = patchSize / 2
    val predX = ((curXNorm + velXNorm) * w).roundToInt()
    val predY = ((curYNorm + velYNorm) * h).roundToInt()
    val searchR = max(patchSize, (min(w, h) * 0.14).roundToInt())

    val luma = toLuma(bitmap)
    var bestScore = -1.0
    var bestCx = predX
    var bestCy = predY

    val minCx = max(half, predX - searchR)
    val maxCx = min(w - half - 1, predX + searchR)
    val minCy = max(half, predY - searchR)
    val maxCy = min(h - half - 1, predY + searchR)

    // Coarse 3px scan, then 1px refinement around best candidate.
    for (cy in minCy..maxCy step 3) {
      for (cx in minCx..maxCx step 3) {
        val score = nccScore(luma, w, cx, cy, half, tpl)
        if (score > bestScore) {
          bestScore = score
          bestCx = cx
          bestCy = cy
        }
      }
    }

    val refMinX = max(half, bestCx - 3)
    val refMaxX = min(w - half - 1, bestCx + 3)
    val refMinY = max(half, bestCy - 3)
    val refMaxY = min(h - half - 1, bestCy + 3)
    for (cy in refMinY..refMaxY) {
      for (cx in refMinX..refMaxX) {
        val score = nccScore(luma, w, cx, cy, half, tpl)
        if (score > bestScore) {
          bestScore = score
          bestCx = cx
          bestCy = cy
        }
      }
    }

    val confidence = bestScore.coerceIn(0.0, 1.0)
    if (confidence >= 0.45) {
      val nextX = bestCx.toDouble() / w
      val nextY = bestCy.toDouble() / h
      velXNorm = 0.6 * (nextX - curXNorm) + 0.4 * velXNorm
      velYNorm = 0.6 * (nextY - curYNorm) + 0.4 * velYNorm
      curXNorm = nextX
      curYNorm = nextY

      if (confidence >= 0.78) {
        val fresh = extractLumaPatchFromArray(luma, w, bestCx, bestCy, patchSize)
        for (i in tpl.indices) {
          tpl[i] = tpl[i] * 0.9f + fresh[i] * 0.1f
        }
      }
    }

    return EquipmentMatch(curXNorm, curYNorm, radiusNorm, confidence, sourceKind)
  }

  private fun toLuma(bitmap: Bitmap): FloatArray {
    val w = bitmap.width
    val h = bitmap.height
    val pixels = IntArray(w * h)
    bitmap.getPixels(pixels, 0, w, 0, 0, w, h)
    val luma = FloatArray(w * h)
    for (i in pixels.indices) {
      val c = pixels[i]
      val r = (c ushr 16) and 0xFF
      val g = (c ushr 8) and 0xFF
      val b = c and 0xFF
      luma[i] = 0.299f * r + 0.587f * g + 0.114f * b
    }
    return luma
  }

  private fun extractLumaPatch(bitmap: Bitmap, cx: Int, cy: Int, size: Int): FloatArray {
    val luma = toLuma(bitmap)
    return extractLumaPatchFromArray(luma, bitmap.width, cx, cy, size)
  }

  private fun extractLumaPatchFromArray(luma: FloatArray, w: Int, cx: Int, cy: Int, size: Int): FloatArray {
    val h = luma.size / w
    val half = size / 2
    val out = FloatArray(size * size)
    var idx = 0
    for (dy in -half..half) {
      val y = (cy + dy).coerceIn(0, h - 1)
      val row = y * w
      for (dx in -half..half) {
        val x = (cx + dx).coerceIn(0, w - 1)
        out[idx++] = luma[row + x]
      }
    }
    return out
  }

  private fun nccScore(luma: FloatArray, w: Int, cx: Int, cy: Int, half: Int, tpl: FloatArray): Double {
    var sumT = 0.0
    var sumI = 0.0
    var sumTT = 0.0
    var sumII = 0.0
    var sumTI = 0.0
    val size = half * 2 + 1
    var k = 0
    for (dy in -half..half) {
      val row = (cy + dy) * w
      for (dx in -half..half) {
        val t = tpl[k++].toDouble()
        val im = luma[row + cx + dx].toDouble()
        sumT += t
        sumI += im
        sumTT += t * t
        sumII += im * im
        sumTI += t * im
      }
    }
    val n = (size * size).toDouble()
    val num = n * sumTI - sumT * sumI
    val den = sqrt(max(1e-6, (n * sumTT - sumT * sumT) * (n * sumII - sumI * sumI)))
    return num / den
  }
}
