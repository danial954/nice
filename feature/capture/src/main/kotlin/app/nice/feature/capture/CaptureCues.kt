package app.nice.feature.capture

import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.speech.tts.TextToSpeech
import android.util.Log
import java.util.Locale

/**
 * Sound for guided capture, so the person in front of the camera (who may not see the screen in
 * helper mode) knows what happens: a short beep when the pose is right, a double beep for each
 * accepted still. Instructions are spoken only if the phone has a Persian text-to-speech voice;
 * many phones have none, so nothing depends on it.
 */
internal class CaptureSound(context: Context, toneVolume: Int) : AutoCloseable {
    private val appContext = context.applicationContext
    private val tone: ToneGenerator? = runCatching { ToneGenerator(AudioManager.STREAM_MUSIC, toneVolume) }
        .onFailure { Log.w(TAG, "No tone generator", it) }
        .getOrNull()
    private var tts: TextToSpeech? = null
    @Volatile private var voiceReady = false

    init {
        tts = TextToSpeech(appContext) { status ->
            val engine = tts ?: return@TextToSpeech
            voiceReady = status == TextToSpeech.SUCCESS &&
                engine.isLanguageAvailable(PERSIAN) >= TextToSpeech.LANG_AVAILABLE &&
                engine.setLanguage(PERSIAN) >= TextToSpeech.LANG_AVAILABLE
        }
    }

    fun inWindow() {
        tone?.startTone(ToneGenerator.TONE_PROP_BEEP, BEEP_MILLIS)
    }

    fun accepted() {
        tone?.startTone(ToneGenerator.TONE_PROP_BEEP2, BEEP_MILLIS * 2)
    }

    fun say(text: String) {
        if (voiceReady) tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, UTTERANCE)
    }

    override fun close() {
        tone?.release()
        tts?.shutdown()
        tts = null
    }

    private companion object {
        const val TAG = "CaptureSound"
        const val BEEP_MILLIS = 120
        const val UTTERANCE = "capture"
        val PERSIAN: Locale = Locale.forLanguageTag("fa-IR")
    }
}
