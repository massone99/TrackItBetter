package expo.modules.vbtvision

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileWriter
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.hypot
import kotlin.math.max

class VbtVisionModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val scope = CoroutineScope(Dispatchers.Default)
  private var activeJob: Job? = null
  private val cancelled = AtomicBoolean(false)

  override fun definition() = ModuleDefinition {
    Name("VbtVision")

    Events("onVbtProgress")

    AsyncFunction("extractPreviewFrame") { videoUri: String, timeMs: Double, promise: Promise ->
      scope.launch {
        try {
          val preview = VideoFrameDecoder.extractPreviewFrame(context, videoUri, timeMs.toLong())
          promise.resolve(
            mapOf(
              "uri" to preview.uri,
              "width" to preview.width,
              "height" to preview.height,
              "durationMs" to preview.durationMs.toDouble(),
            )
          )
        } catch (t: Throwable) {
          promise.reject("VBT_PREVIEW_ERROR", t.message ?: "Preview frame extraction failed", t)
        }
      }
    }

    Function("cancelAnalysis") {
      cancelled.set(true)
      activeJob?.cancel()
      null
    }

    AsyncFunction("detectImagePose") { imageUri: String, modelUri: String, promise: Promise ->
      scope.launch {
        var landmarker: PoseLandmarker? = null
        var bitmap: Bitmap? = null
        try {
          val parsed = Uri.parse(imageUri)
          val decoded = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val source = if (parsed.scheme == "content") {
              ImageDecoder.createSource(context.contentResolver, parsed)
            } else {
              ImageDecoder.createSource(File(parsed.path ?: imageUri))
            }
            ImageDecoder.decodeBitmap(source) { decoder, _, _ ->
              decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
              decoder.isMutableRequired = false
            }
          } else {
            val raw = if (parsed.scheme == "content") {
              context.contentResolver.openInputStream(parsed)?.use { BitmapFactory.decodeStream(it) }
            } else {
              BitmapFactory.decodeFile(parsed.path ?: imageUri)
            }
            raw?.let {
              if (it.config == Bitmap.Config.ARGB_8888) it
              else it.copy(Bitmap.Config.ARGB_8888, false).also { copy -> if (copy !== it) it.recycle() }
            }
          } ?: throw IllegalStateException("Could not decode image at $imageUri")

          bitmap = decoded
          val width = decoded.width
          val height = decoded.height
          val modelBuffer = loadModelBuffer(modelUri)
          val base = BaseOptions.builder()
            .setModelAssetBuffer(modelBuffer)
            .setDelegate(Delegate.CPU)
            .build()
          val opts = PoseLandmarker.PoseLandmarkerOptions.builder()
            .setBaseOptions(base)
            .setRunningMode(RunningMode.IMAGE)
            .setNumPoses(1)
            .setMinPoseDetectionConfidence(0.25f)
            .build()
          landmarker = PoseLandmarker.createFromOptions(context, opts)
          val result = landmarker.detect(BitmapImageBuilder(decoded).build())
          val pose = result.landmarks().firstOrNull()
          val cocoIndices = intArrayOf(0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28)
          val keypoints = cocoIndices.map { mpIdx ->
            if (pose != null && mpIdx < pose.size) {
              val lm = pose[mpIdx]
              val score = if (lm.visibility().isPresent) lm.visibility().get().toDouble() else 1.0
              mapOf(
                "x" to lm.x().toDouble() * width,
                "y" to lm.y().toDouble() * height,
                "score" to score,
              )
            } else {
              mapOf("x" to 0.0, "y" to 0.0, "score" to 0.0)
            }
          }
          promise.resolve(
            mapOf(
              "width" to width,
              "height" to height,
              "keypoints" to keypoints,
            )
          )
        } catch (t: Throwable) {
          promise.reject("POSE_DETECT_ERROR", t.message ?: "Pose detection failed", t)
        } finally {
          try {
            landmarker?.close()
          } catch (_: Throwable) {
          }
          try {
            bitmap?.recycle()
          } catch (_: Throwable) {
          }
        }
      }
    }

    AsyncFunction("startLiveRecording") { outputUri: String, promise: Promise ->
      val settled = AtomicBoolean(false)
      val safeResolve: (Map<String, Any?>) -> Unit = { payload ->
        if (settled.compareAndSet(false, true)) {
          try {
            promise.resolve(payload)
          } catch (_: Throwable) {
          }
        }
      }
      val view = VbtLiveCameraView.currentInstance?.get()
      if (view == null) {
        safeResolve(
          mapOf(
            "started" to false,
            "uri" to null,
            "recordingStartMs" to android.os.SystemClock.elapsedRealtime().toDouble(),
            "reason" to "live_camera_not_ready",
          )
        )
        return@AsyncFunction
      }
      view.startVideoRecording(outputUri, safeResolve)
    }

    AsyncFunction("stopLiveRecording") { promise: Promise ->
      val settled = AtomicBoolean(false)
      val safeResolve: (Map<String, Any?>) -> Unit = { payload ->
        if (settled.compareAndSet(false, true)) {
          try {
            promise.resolve(payload)
          } catch (_: Throwable) {
          }
        }
      }
      val view = VbtLiveCameraView.currentInstance?.get()
      if (view == null) {
        safeResolve(
          mapOf(
            "uri" to null,
            "sizeBytes" to 0.0,
            "durationMs" to 0.0,
            "recordingStartMs" to -1.0,
            "error" to null,
          )
        )
        return@AsyncFunction
      }
      view.stopVideoRecording(safeResolve)
    }

    AsyncFunction("analyzeVideo") { videoUri: String, modelUri: String, options: Map<String, Any?>, promise: Promise ->
      cancelled.set(false)
      activeJob?.cancel()
      activeJob = scope.launch {
        var landmarker: PoseLandmarker? = null
        try {
          val maxFps = (options["maxFps"] as? Number)?.toInt() ?: 60
          val trackEquipment = (options["trackEquipment"] as? Boolean) ?: false
          val seedX = (options["seedXNorm"] as? Number)?.toDouble() ?: 0.5
          val seedY = (options["seedYNorm"] as? Number)?.toDouble() ?: 0.5
          val seedRadius = (options["seedRadiusNorm"] as? Number)?.toDouble() ?: 0.04
          val equipmentSource = (options["equipmentSource"] as? String) ?: "equipment"

          val modelBuffer = loadModelBuffer(modelUri)
          landmarker = createLandmarker(modelBuffer)

          val equipmentTracker = if (trackEquipment) EquipmentTracker(seedX, seedY, seedRadius, equipmentSource) else null
          val cameraEstimator = CameraMotionEstimator()

          var videoW = 0
          var videoH = 0
          var durationMs = 0L
          var estimatedFrames = 0
          val framesJson = JSONArray()

          var prevTorsoCenter: Pair<Double, Double>? = null
          var lastTsMs = -1L

          VideoFrameDecoder.decodeFrames(
            context = context,
            videoUri = videoUri,
            maxFps = maxFps,
            shouldCancel = { cancelled.get() },
            onMetadata = { w, h, durMs, est ->
              videoW = w
              videoH = h
              durationMs = durMs
              estimatedFrames = est
              sendEvent("onVbtProgress", mapOf("stage" to "decoding", "doneFrames" to 0, "estimatedTotalFrames" to est))
            },
            onFrame = { frame ->
              val mpImage = BitmapImageBuilder(frame.bitmap).build()
              // MediaPipe RunningMode.VIDEO requires strictly increasing integer millisecond timestamps.
              val monotonicMs = max(lastTsMs + 1L, frame.timestampMs.toLong())
              lastTsMs = monotonicMs

              val result = landmarker.detectForVideo(mpImage, monotonicMs)
              val chosenPose = selectPrimaryAthlete(result.landmarks(), prevTorsoCenter)
              if (chosenPose != null) {
                prevTorsoCenter = torsoCenterOf(chosenPose)
              }

              val eqMatch = equipmentTracker?.update(frame.bitmap)
              val camShift = cameraEstimator.estimate(frame.bitmap)
              frame.bitmap.recycle()

              val fObj = JSONObject()
              fObj.put("frameIndex", frame.frameIndex)
              fObj.put("timestampMs", frame.timestampMs)
              fObj.put("width", videoW)
              fObj.put("height", videoH)

              val lmsArr = JSONArray()
              if (chosenPose != null) {
                for (lm in chosenPose) {
                  val lmObj = JSONObject()
                  lmObj.put("x", lm.x().toDouble())
                  lmObj.put("y", lm.y().toDouble())
                  lmObj.put("z", lm.z().toDouble())
                  lmObj.put("visibility", lm.visibility().orElse(1f).toDouble())
                  lmObj.put("presence", lm.presence().orElse(1f).toDouble())
                  lmsArr.put(lmObj)
                }
              }
              fObj.put("landmarks", lmsArr)

              if (eqMatch != null) {
                val eqObj = JSONObject()
                eqObj.put("x", eqMatch.xNorm)
                eqObj.put("y", eqMatch.yNorm)
                eqObj.put("radiusNorm", eqMatch.radiusNorm)
                eqObj.put("confidence", eqMatch.confidence)
                eqObj.put("source", eqMatch.source)
                fObj.put("equipment", eqObj)
              }

              val camObj = JSONObject()
              camObj.put("dxPx", camShift.dxPx)
              camObj.put("dyPx", camShift.dyPx)
              camObj.put("confidence", camShift.confidence)
              fObj.put("cameraShift", camObj)

              framesJson.put(fObj)

              if (frame.frameIndex % 10 == 0) {
                sendEvent(
                  "onVbtProgress",
                  mapOf(
                    "stage" to "analyzing",
                    "doneFrames" to frame.frameIndex + 1,
                    "estimatedTotalFrames" to estimatedFrames,
                  ),
                )
              }
            },
          )

          if (cancelled.get()) {
            promise.reject("VBT_CANCELLED", "Analysis cancelled by user", null)
            return@launch
          }

          val outObj = JSONObject()
          outObj.put("version", 1)
          outObj.put("width", videoW)
          outObj.put("height", videoH)
          outObj.put("durationMs", durationMs.toDouble())
          outObj.put("frames", framesJson)

          val outFile = File(context.cacheDir, "vbt-raw-${UUID.randomUUID()}.json")
          FileWriter(outFile).use { it.write(outObj.toString()) }

          promise.resolve(
            mapOf(
              "trackUri" to Uri.fromFile(outFile).toString(),
              "width" to videoW,
              "height" to videoH,
              "durationMs" to durationMs.toDouble(),
              "frameCount" to framesJson.length(),
            )
          )
        } catch (t: Throwable) {
          promise.reject("VBT_ANALYZE_ERROR", t.message ?: "VBT video analysis failed", t)
        } finally {
          try {
            landmarker?.close()
          } catch (_: Throwable) {
          }
        }
      }
    }

    View(VbtLiveCameraView::class) {
      Events("onLiveFrame", "onLiveError")

      Prop("active") { view: VbtLiveCameraView, active: Boolean ->
        view.active = active
      }

      Prop("modelUri") { view: VbtLiveCameraView, modelUri: String? ->
        view.modelUri = modelUri
      }

      Prop("facingFront") { view: VbtLiveCameraView, facingFront: Boolean ->
        view.facingFront = facingFront
      }
    }
  }

  private fun loadModelBuffer(modelUri: String): ByteBuffer {
    val parsed = Uri.parse(modelUri)
    val path = parsed.path ?: modelUri
    val file = File(path)
    if (!file.exists()) {
      throw IllegalStateException("MediaPipe model file not found at $path")
    }
    FileInputStream(file).use { fis ->
      val channel = fis.channel
      return channel.map(FileChannel.MapMode.READ_ONLY, 0, channel.size())
    }
  }

  private fun createLandmarker(modelBuffer: ByteBuffer): PoseLandmarker {
    fun build(delegate: Delegate): PoseLandmarker {
      val base = BaseOptions.builder()
        .setModelAssetBuffer(modelBuffer)
        .setDelegate(delegate)
        .build()
      val opts = PoseLandmarker.PoseLandmarkerOptions.builder()
        .setBaseOptions(base)
        .setRunningMode(RunningMode.VIDEO)
        .setNumPoses(2)
        .setMinPoseDetectionConfidence(0.45f)
        .setMinPosePresenceConfidence(0.45f)
        .setMinTrackingConfidence(0.45f)
        .build()
      return PoseLandmarker.createFromOptions(context, opts)
    }
    return try {
      build(Delegate.GPU)
    } catch (_: Throwable) {
      modelBuffer.rewind()
      build(Delegate.CPU)
    }
  }

  /** Keeps consistent tracking of the primary athlete across frames via torso centroid proximity. */
  private fun selectPrimaryAthlete(
    poses: List<List<NormalizedLandmark>>,
    prevCenter: Pair<Double, Double>?,
  ): List<NormalizedLandmark>? {
    if (poses.isEmpty()) return null
    if (poses.size == 1 || prevCenter == null) {
      // Initial frame: pick largest/most confident pose near frame center.
      return poses.maxByOrNull { pose ->
        val c = torsoCenterOf(pose)
        val centerDist = hypot(c.first - 0.5, c.second - 0.5)
        val span = torsoSpanOf(pose)
        span - centerDist * 0.4
      }
    }
    return poses.minByOrNull { pose ->
      val c = torsoCenterOf(pose)
      hypot(c.first - prevCenter.first, c.second - prevCenter.second)
    }
  }

  private fun torsoCenterOf(pose: List<NormalizedLandmark>): Pair<Double, Double> {
    if (pose.size <= 24) return Pair(0.5, 0.5)
    val x = (pose[11].x() + pose[12].x() + pose[23].x() + pose[24].x()) / 4.0
    val y = (pose[11].y() + pose[12].y() + pose[23].y() + pose[24].y()) / 4.0
    return Pair(x, y)
  }

  private fun torsoSpanOf(pose: List<NormalizedLandmark>): Double {
    if (pose.size <= 24) return 0.0
    val sx = (pose[11].x() + pose[12].x()) / 2.0
    val sy = (pose[11].y() + pose[12].y()) / 2.0
    val hx = (pose[23].x() + pose[24].x()) / 2.0
    val hy = (pose[23].y() + pose[24].y()) / 2.0
    return hypot(sx - hx, sy - hy)
  }
}
