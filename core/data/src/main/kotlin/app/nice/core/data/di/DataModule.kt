package app.nice.core.data.di

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.preferencesDataStoreFile
import app.nice.core.common.dispatchers.Dispatcher
import app.nice.core.common.dispatchers.NiceDispatchers
import app.nice.core.data.ai.GapGptImageEditor
import app.nice.core.data.ai.ImageEditor
import app.nice.core.data.capture.CaptureStore
import app.nice.core.data.prefs.DataStoreUserPreferencesRepository
import app.nice.core.data.prefs.UserPreferencesRepository
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import java.io.File
import javax.inject.Singleton
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers

@Module
@InstallIn(SingletonComponent::class)
internal abstract class DataBindingsModule {
    @Binds
    abstract fun bindUserPreferencesRepository(impl: DataStoreUserPreferencesRepository): UserPreferencesRepository

    @Binds
    abstract fun bindImageEditor(impl: GapGptImageEditor): ImageEditor
}

@Module
@InstallIn(SingletonComponent::class)
internal object DataProvidersModule {
    private const val SETTINGS_FILE = "nice_settings"
    private const val CAPTURES_DIR = "captures"

    /** Capture sets live in app-private files only (excluded from backup). */
    @Provides
    @Singleton
    fun provideCaptureStore(@ApplicationContext context: Context): CaptureStore =
        CaptureStore(File(context.filesDir, CAPTURES_DIR))

    @Provides
    @Singleton
    fun provideSettingsDataStore(@ApplicationContext context: Context): DataStore<Preferences> =
        PreferenceDataStoreFactory.create(produceFile = { context.preferencesDataStoreFile(SETTINGS_FILE) })

    @Provides
    @Dispatcher(NiceDispatchers.IO)
    fun provideIoDispatcher(): CoroutineDispatcher = Dispatchers.IO

    @Provides
    @Dispatcher(NiceDispatchers.Default)
    fun provideDefaultDispatcher(): CoroutineDispatcher = Dispatchers.Default
}
