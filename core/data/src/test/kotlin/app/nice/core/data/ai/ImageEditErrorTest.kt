package app.nice.core.data.ai

import kotlin.test.Test
import kotlin.test.assertEquals

class ImageEditErrorTest {
    @Test
    fun refusalsAreExplained() {
        assertEquals(ImageEditError.KEY, errorFor(401, "invalid token"))
        assertEquals(ImageEditError.QUOTA, errorFor(403, "pre_consume_token_quota_failed"))
        assertEquals(ImageEditError.QUOTA, errorFor(429, ""))
        assertEquals(ImageEditError.SERVER, errorFor(502, "bad gateway"))
    }
}
