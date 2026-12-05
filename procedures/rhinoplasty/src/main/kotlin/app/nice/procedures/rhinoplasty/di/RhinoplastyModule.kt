package app.nice.procedures.rhinoplasty.di

import android.content.Context
import app.nice.procedures.api.Procedure
import app.nice.procedures.api.ProcedureConfig
import app.nice.procedures.rhinoplasty.Rhinoplasty
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import dagger.multibindings.IntoSet
import javax.inject.Singleton

/** Registers rhinoplasty into the `Set<Procedure>` the ProcedureRegistry discovers. */
@Module
@InstallIn(SingletonComponent::class)
object RhinoplastyModule {
    @Provides
    @IntoSet
    @Singleton
    fun provideRhinoplasty(@ApplicationContext context: Context): Procedure {
        val json = context.assets.open(Rhinoplasty.CONFIG_ASSET).bufferedReader().use { it.readText() }
        return Rhinoplasty(ProcedureConfig.parse(json, Rhinoplasty.ID))
    }
}
