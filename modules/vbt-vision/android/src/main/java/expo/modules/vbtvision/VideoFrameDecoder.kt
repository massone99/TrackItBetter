package expo.modules.vbtvision

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.media.Image
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import java.io.File
import java.io.FileOutputStream
import kotlin.math.max
import kotlin.math.roundToInt

data class DecodedFrameInfo(
  val frameIndex: Int,
  val timestampMs: Double,
  val bitmap: Bitmap,
)

data class PreviewFrameResult(
  val uri: String,
  val width: Int,
  val height: Int,
  val durationMs: Long,
)

object VideoFrameDecoder {
  private const val MAX_DECODE_EDGE = 720
  private const val CODEC_TIMEOUT_US = 10_000L

  fun extractPreviewFrame(context: Context, videoUri: String, timeMs: Long): PreviewFrameResult {
    val retriever = MediaMetadataRetriever()
    try {
      setRetrieverSource(context, retriever, videoUri)
      val durationStr = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
      val durationMs = durationStr?.toLongOrNull() ?: 0L
      val targetUs = max(0L, timeMs) * 1000L
      val rawBitmap = retriever.getFrameAtTime(targetUs, MediaMetadataRetriever.OPTION_CLOSEST)
        ?: retriever.getFrameAtTime(0L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
        ?: throw IllegalStateException("Could not decode preview frame from video")

      val outFile = File(context.cacheDir, "vbt-preview-${System.currentTimeMillis()}.jpg")
      FileOutputStream(outFile).use { fos ->
        rawBitmap.compress(Bitmap.CompressFormat.JPEG, 88, fos)
      }
      val w = rawBitmap.width
      val h = rawBitmap.height
      rawBitmap.recycle()
      return PreviewFrameResult(
        uri = Uri.fromFile(outFile).toString(),
        width = w,
        height = h,
        durationMs = durationMs,
      )
    } finally {
      try {
        retriever.release()
      } catch (_: Throwable) {
      }
    }
  }

  /**
   * Decodes frames sequentially using MediaExtractor + MediaCodec and emits exact
   * presentation timestamps (`presentationTimeUs / 1000.0`) without assuming a constant FPS.
   */
  fun decodeFrames(
    context: Context,
    videoUri: String,
    maxFps: Int,
    shouldCancel: () -> Boolean,
    onMetadata: (width: Int, height: Int, durationMs: Long, estimatedFrames: Int) -> Unit,
    onFrame: (DecodedFrameInfo) -> Unit,
  ) {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      setExtractorSource(context, extractor, videoUri)
      var videoTrack = -1
      var format: MediaFormat? = null
      for (i in 0 until extractor.trackCount) {
        val f = extractor.getTrackFormat(i)
        val mime = f.getString(MediaFormat.KEY_MIME) ?: ""
        if (mime.startsWith("video/")) {
          videoTrack = i
          format = f
          break
        }
      }
      if (videoTrack < 0 || format == null) {
        throw IllegalStateException("No video track found in file")
      }
      extractor.selectTrack(videoTrack)

      val mime = format.getString(MediaFormat.KEY_MIME)!!
      val rawW = format.getInteger(MediaFormat.KEY_WIDTH)
      val rawH = format.getInteger(MediaFormat.KEY_HEIGHT)
      val durationUs = if (format.containsKey(MediaFormat.KEY_DURATION)) {
        format.getLong(MediaFormat.KEY_DURATION)
      } else 0L
      val rotation = readRotation(context, videoUri, format)
      val uprightW = if (rotation == 90 || rotation == 270) rawH else rawW
      val uprightH = if (rotation == 90 || rotation == 270) rawW else rawH
      val scale = minOf(1f, MAX_DECODE_EDGE.toFloat() / max(uprightW, uprightH).toFloat())
      val outW = max(16, (uprightW * scale).roundToInt())
      val outH = max(16, (uprightH * scale).roundToInt())

      val frameRate = if (format.containsKey(MediaFormat.KEY_FRAME_RATE)) {
        format.getInteger(MediaFormat.KEY_FRAME_RATE).coerceIn(1, 240)
      } else 30
      val estFrames = if (durationUs > 0) ((durationUs / 1_000_000.0) * frameRate).roundToInt() else 0
      onMetadata(outW, outH, durationUs / 1000L, estFrames)

      format.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
      codec = MediaCodec.createDecoderByType(mime)
      codec.configure(format, null, null, 0)
      codec.start()

      val bufferInfo = MediaCodec.BufferInfo()
      var inputDone = false
      var outputDone = false
      var frameIdx = 0
      var lastEmittedPtsUs = -1L
      val minDeltaUs = if (maxFps > 0) (1_000_000.0 / maxFps).toLong() else 0L

      while (!outputDone && !shouldCancel()) {
        if (!inputDone) {
          val inIndex = codec.dequeueInputBuffer(CODEC_TIMEOUT_US)
          if (inIndex >= 0) {
            val inBuf = codec.getInputBuffer(inIndex)!!
            val sampleSize = extractor.readSampleData(inBuf, 0)
            if (sampleSize < 0) {
              codec.queueInputBuffer(inIndex, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputDone = true
            } else {
              val ptsUs = extractor.sampleTime
              codec.queueInputBuffer(inIndex, 0, sampleSize, ptsUs, 0)
              extractor.advance()
            }
          }
        }

        val outIndex = codec.dequeueOutputBuffer(bufferInfo, CODEC_TIMEOUT_US)
        if (outIndex >= 0) {
          val isEos = (bufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0
          val ptsUs = bufferInfo.presentationTimeUs
          val keepFrame = minDeltaUs <= 0L || lastEmittedPtsUs < 0L || (ptsUs - lastEmittedPtsUs >= minDeltaUs * 85L / 100L)

          if (bufferInfo.size > 0 && keepFrame) {
            val image = codec.getOutputImage(outIndex)
            if (image != null) {
              try {
                val bmp = yuvImageToBitmap(image, rotation, scale)
                lastEmittedPtsUs = ptsUs
                onFrame(DecodedFrameInfo(frameIdx, ptsUs / 1000.0, bmp))
                frameIdx += 1
              } finally {
                image.close()
              }
            }
          }
          codec.releaseOutputBuffer(outIndex, false)
          if (isEos) outputDone = true
        }
      }
    } finally {
      try {
        codec?.stop()
        codec?.release()
      } catch (_: Throwable) {
      }
      try {
        extractor.release()
      } catch (_: Throwable) {
      }
    }
  }

  private fun setRetrieverSource(context: Context, retriever: MediaMetadataRetriever, uriString: String) {
    val parsed = Uri.parse(uriString)
    if (parsed.scheme == "content") {
      retriever.setDataSource(context, parsed)
    } else if (parsed.scheme == "file" && parsed.path != null) {
      retriever.setDataSource(parsed.path)
    } else {
      retriever.setDataSource(uriString)
    }
  }

  private fun setExtractorSource(context: Context, extractor: MediaExtractor, uriString: String) {
    val parsed = Uri.parse(uriString)
    if (parsed.scheme == "content") {
      extractor.setDataSource(context, parsed, null)
    } else if (parsed.scheme == "file" && parsed.path != null) {
      extractor.setDataSource(parsed.path!!)
    } else {
      extractor.setDataSource(uriString)
    }
  }

  private fun readRotation(context: Context, uriString: String, format: MediaFormat): Int {
    if (format.containsKey(MediaFormat.KEY_ROTATION)) {
      return format.getInteger(MediaFormat.KEY_ROTATION)
    }
    val retriever = MediaMetadataRetriever()
    return try {
      setRetrieverSource(context, retriever, uriString)
      retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
    } catch (_: Throwable) {
      0
    } finally {
      try {
        retriever.release()
      } catch (_: Throwable) {
      }
    }
  }

  private fun yuvImageToBitmap(image: Image, rotationDeg: Int, scale: Float): Bitmap {
    val w = image.width
    val h = image.height
    val yPlane = image.planes[0]
    val uPlane = image.planes[1]
    val vPlane = image.planes[2]

    val yBuf = yPlane.buffer
    val uBuf = uPlane.buffer
    val vBuf = vPlane.buffer
    val yRowStride = yPlane.rowStride
    val yPixStride = yPlane.pixelStride
    val uRowStride = uPlane.rowStride
    val uPixStride = uPlane.pixelStride
    val vRowStride = vPlane.rowStride
    val vPixStride = vPlane.pixelStride

    val step = if (scale < 0.55f) 2 else 1
    val dw = max(1, w / step)
    val dh = max(1, h / step)
    val argb = IntArray(dw * dh)

    for (dy in 0 until dh) {
      val sy = dy * step
      val yRow = sy * yRowStride
      val uvRow = (sy shr 1) * uRowStride
      val vRow = (sy shr 1) * vRowStride
      for (dx in 0 until dw) {
        val sx = dx * step
        val yVal = (yBuf.get(yRow + sx * yPixStride).toInt() and 0xFF) - 16
        val uvCol = sx shr 1
        val uVal = (uBuf.get(uvRow + uvCol * uPixStride).toInt() and 0xFF) - 128
        val vVal = (vBuf.get(vRow + uvCol * vPixStride).toInt() and 0xFF) - 128

        val y1192 = 1192 * max(0, yVal)
        var r = y1192 + 1634 * vVal
        var g = y1192 - 833 * vVal - 400 * uVal
        var b = y1192 + 2066 * uVal

        r = (r shr 10).coerceIn(0, 255)
        g = (g shr 10).coerceIn(0, 255)
        b = (b shr 10).coerceIn(0, 255)
        argb[dy * dw + dx] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
      }
    }

    val rawBmp = Bitmap.createBitmap(argb, dw, dh, Bitmap.Config.ARGB_8888)
    val postScale = scale * step
    if (rotationDeg == 0 && kotlin.math.abs(postScale - 1f) < 0.05f) {
      return rawBmp
    }
    val matrix = Matrix()
    if (rotationDeg != 0) matrix.postRotate(rotationDeg.toFloat())
    if (kotlin.math.abs(postScale - 1f) >= 0.05f) matrix.postScale(postScale, postScale)
    val rotated = Bitmap.createBitmap(rawBmp, 0, 0, dw, dh, matrix, true)
    rawBmp.recycle()
    return rotated
  }
}
