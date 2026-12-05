package app.nice.core.common.dispatchers

import javax.inject.Qualifier

/** Qualifier for injected coroutine dispatchers, so tests can replace them. */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class Dispatcher(val niceDispatcher: NiceDispatchers)

enum class NiceDispatchers {
    Default,
    IO,
}
