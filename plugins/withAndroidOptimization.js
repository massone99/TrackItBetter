const fs = require("fs");
const path = require("path");
const { withDangerousMod, withGradleProperties } = require("expo/config-plugins");

const KEEP_MARKER = "# TrackItBetter R8 keep rules";
const KEEP_RULES = `
${KEEP_MARKER}
-keep class com.google.mediapipe.** { *; }
-keep class com.google.protobuf.** { *; }
-keep class * extends com.google.protobuf.GeneratedMessageLite { *; }
-keep class androidx.camera.** { *; }
-keep class androidx.media3.** { *; }
-keep class expo.modules.** { *; }
-keep class com.trackitbetter.** { *; }
-keep class com.shopify.reactnative.skia.** { *; }
-keep class com.margelo.nitro.** { *; }
-keep class org.sqlite.** { *; }
-keep class com.swmansion.** { *; }
-keep class kotlin.Metadata { *; }
-keepattributes Signature,InnerClasses,EnclosingMethod,RuntimeVisibleAnnotations,AnnotationDefault
-dontwarn com.google.mediapipe.**
-dontwarn org.checkerframework.**
-dontwarn javax.lang.model.**
-dontwarn javax.tools.**
-dontwarn com.google.auto.value.**
`;

function setGradleProperty(properties, key, value) {
  const existing = properties.find((item) => item.type === "property" && item.key === key);
  if (existing) {
    existing.value = value;
  } else {
    properties.push({ type: "property", key, value });
  }
}

module.exports = function withAndroidOptimization(config) {
  config = withGradleProperties(config, (mod) => {
    setGradleProperty(mod.modResults, "android.enableMinifyInReleaseBuilds", "true");
    setGradleProperty(mod.modResults, "android.enableShrinkResourcesInReleaseBuilds", "true");
    setGradleProperty(mod.modResults, "expo.gif.enabled", "false");
    return mod;
  });

  config = withDangerousMod(config, [
    "android",
    async (mod) => {
      const proguardPath = path.join(mod.modRequest.platformProjectRoot, "app", "proguard-rules.pro");
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, "utf8");
        if (!current.includes(KEEP_MARKER)) {
          fs.writeFileSync(proguardPath, `${current.trimEnd()}\n${KEEP_RULES}`);
        }
      }
      return mod;
    },
  ]);

  return config;
};
