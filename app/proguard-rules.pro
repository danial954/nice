# Nice release shrinking rules.
# Type-safe navigation routes are @Serializable objects: keep their serializers.
-keepattributes *Annotation*, InnerClasses
-keep,includedescriptorclasses class app.nice.**$$serializer { *; }
-keepclassmembers class app.nice.** {
    *** Companion;
}
-keepclasseswithmembers class app.nice.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep @kotlinx.serialization.Serializable class app.nice.** { *; }

# MediaPipe Tasks: classes are reached from native code and through protobuf reflection.
-keep class com.google.mediapipe.** { *; }
-keep class com.google.protobuf.** { *; }
-dontwarn com.google.mediapipe.**
-dontwarn com.google.protobuf.**
-dontwarn com.google.auto.value.**
-dontwarn javax.lang.model.**
