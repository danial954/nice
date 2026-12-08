package app.nice.procedures.rhinoplasty

import app.nice.face.geometry.Vec2
import app.nice.face.geometry.profile.ProfilePoint
import app.nice.face.geometry.warp.GridWarp
import app.nice.face.geometry.warp.WarpRegion
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.PresetLevel
import app.nice.procedures.api.ProcedureConfig
import app.nice.procedures.api.ProfileGeometry
import java.io.File
import kotlin.math.abs
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class RhinoplastyProfileTest {
    private val config = ProcedureConfig.parse(File("src/main/assets/procedures/rhinoplasty.json").readText(), Rhinoplasty.ID)
    private val rhinoplasty = Rhinoplasty(config)
    private val px = 5f // pixels per mm

    /** A profile facing +x (or mirrored about x = 1000): nose of ~38 mm, upright head. */
    private class Profile(override val facing: Float, override val pixelsPerMm: Float, private val points: Map<ProfilePoint, Vec2>) : ProfileGeometry {
        override fun point(p: ProfilePoint): Vec2? = points[p]
    }

    private fun profile(mirror: Boolean = false, drop: ProfilePoint? = null): Profile {
        val base = mapOf(
            ProfilePoint.NASION to Vec2(500f, 400f),
            ProfilePoint.HUMP to Vec2(565f, 470f),
            ProfilePoint.PRONASALE to Vec2(600f, 560f),
            ProfilePoint.COLUMELLA to Vec2(585f, 590f),
            ProfilePoint.SUBNASALE to Vec2(540f, 600f),
            ProfilePoint.LABRALE_SUPERIUS to Vec2(555f, 660f),
            ProfilePoint.POGONION to Vec2(540f, 800f),
        ).filterKeys { it != drop }
        val points = if (mirror) base.mapValues { Vec2(1000f - it.value.x, it.value.y) } else base
        return Profile(if (mirror) -1f else 1f, px, points)
    }

    private fun values(vararg pairs: Pair<String, Float>) = ParameterValues(mapOf(*pairs))

    private fun move(at: Vec2, vararg pairs: Pair<String, Float>, mirror: Boolean = false): Vec2 =
        assertNotNull(rhinoplasty.profileField(profile(mirror), values(*pairs))).displacement(at.x, at.y)

    private val up = (Vec2(500f, 400f) - Vec2(540f, 600f)).normalized()
    private val fwd = Vec2(up.y, -up.x).let { if (it.x < 0) -it else it }

    @Test
    fun noChangeMovesNothing() {
        assertEquals(Vec2.ZERO, move(Vec2(600f, 560f)))
    }

    @Test
    fun frontOnlyParametersDoNothingInProfile() {
        val d = move(
            Vec2(600f, 560f),
            Rhinoplasty.ALAR_WIDTH to 15f, Rhinoplasty.DORSAL_WIDTH to 20f, Rhinoplasty.TIP_REFINEMENT to 25f,
        )
        assertEquals(Vec2.ZERO, d)
    }

    @Test
    fun humpReductionTakesTheDorsumBackByTheValue() {
        val n = Vec2(500f, 400f); val tip = Vec2(600f, 560f)
        // The hump peak along the chord comes from the HUMP point, clamped to the configured range.
        val axis = tip - n
        val t = (((Vec2(565f, 470f) - n) dot axis) / (axis dot axis))
            .coerceIn(config.tuning("hump_peak_min"), config.tuning("hump_peak_max"))
        val onChord = n + axis * t
        val d = move(onChord, Rhinoplasty.DORSAL_HUMP to 2f)
        assertTrue(abs(d.length - 2f * px) < 0.05f * px, "moved ${d.length / px} mm")
        var out = Vec2(axis.y, -axis.x).normalized()
        if (out.x < 0) out = -out
        assertTrue((d dot out) < 0f, "the dorsum must move back, into the face")
    }

    @Test
    fun humpReductionLeavesNasionTipAndFaceAlone() {
        for (p in listOf(Vec2(500f, 400f), Vec2(600f, 560f), Vec2(540f, 800f), Vec2(470f, 250f))) {
            assertTrue(move(p, Rhinoplasty.DORSAL_HUMP to 4f).length < 0.1f * px, "$p moved")
        }
    }

    @Test
    fun positiveTipRotationTurnsTheTipUp() {
        val tip = Vec2(600f, 560f)
        val d = move(tip, Rhinoplasty.TIP_ROTATION to 10f)
        assertTrue((d dot up) > 0f, "tip must go up")
        // Arc length about the pivot behind the subnasale: |tip − pivot| · 2 sin(5°).
        val noseLength = tip.distanceTo(Vec2(500f, 400f))
        val pivot = Vec2(540f, 600f) - fwd * (config.tuning("profile_pivot_back") * noseLength) +
            up * (config.tuning("profile_pivot_up") * noseLength)
        val expected = tip.distanceTo(pivot) * 2f * sin(Math.toRadians(5.0)).toFloat()
        assertTrue(abs(d.length - expected) < 0.05f * expected, "moved ${d.length}, expected $expected")
        assertTrue((move(tip, Rhinoplasty.TIP_ROTATION to -5f) dot up) < 0f, "negative turns it down")
    }

    @Test
    fun tipRotationTurnsOnlyTheTipNotTheDorsum() {
        // Owner build check (Dec 7): a rotation weight that reached up the dorsum pulled the
        // middle of the dorsum back and turned every style into a scoop.
        val n = Vec2(500f, 400f); val tip = Vec2(600f, 560f)
        for (t in listOf(0.3f, 0.5f)) {
            val onDorsum = n + (tip - n) * t
            assertTrue(move(onDorsum, Rhinoplasty.TIP_ROTATION to 15f).length < 0.3f * px, "dorsum at $t moved")
        }
    }

    @Test
    fun tipRotationLeavesTheDorsumAndTheLipBelow() {
        assertTrue(move(Vec2(500f, 400f), Rhinoplasty.TIP_ROTATION to 15f).length < 0.1f * px, "nasion moved")
        val lipBelow = Vec2(540f, 600f) - up * (12f * px)
        assertTrue(move(lipBelow, Rhinoplasty.TIP_ROTATION to 15f).length < 0.1f * px, "lip moved")
    }

    @Test
    fun tipProjectionMovesTheTipForwardByTheValue() {
        val d = move(Vec2(600f, 560f), Rhinoplasty.TIP_PROJECTION to 2f)
        assertTrue(abs((d dot fwd) - 2f * px) < 0.05f * px, "moved ${(d dot fwd) / px} mm")
        assertTrue((move(Vec2(600f, 560f), Rhinoplasty.TIP_PROJECTION to -2f) dot fwd) < 0f)
    }

    @Test
    fun aMirroredProfileGetsTheMirroredField() {
        for (p in listOf(Vec2(600f, 560f), Vec2(560f, 480f), Vec2(585f, 590f))) {
            val a = move(p, Rhinoplasty.DORSAL_HUMP to 3f, Rhinoplasty.TIP_ROTATION to 8f, Rhinoplasty.TIP_PROJECTION to 1f)
            val b = move(Vec2(1000f - p.x, p.y), Rhinoplasty.DORSAL_HUMP to 3f, Rhinoplasty.TIP_ROTATION to 8f,
                Rhinoplasty.TIP_PROJECTION to 1f, mirror = true)
            assertTrue(abs(a.x + b.x) < 1e-3f && abs(a.y - b.y) < 1e-3f, "$a vs $b at $p")
        }
    }

    @Test
    fun withoutTheKeyPointsThereIsNoField() {
        for (missing in listOf(ProfilePoint.NASION, ProfilePoint.PRONASALE, ProfilePoint.SUBNASALE)) {
            assertNull(rhinoplasty.profileField(profile(drop = missing), values(Rhinoplasty.DORSAL_HUMP to 2f)))
        }
        // Without a hump point the default hump position is used.
        assertNotNull(rhinoplasty.profileField(profile(drop = ProfilePoint.HUMP), values(Rhinoplasty.DORSAL_HUMP to 2f)))
    }

    @Test
    fun presetsAndLimitsKeepMostOfTheEdit() {
        val region = WarpRegion(600f - 60f * px, 520f - 60f * px, 120f * px)
        val presets = PresetLevel.entries.map { config.presets.getValue(it) }
        val limits = listOf(
            values(Rhinoplasty.DORSAL_HUMP to 4f, Rhinoplasty.TIP_ROTATION to 15f, Rhinoplasty.TIP_PROJECTION to 2f),
            values(Rhinoplasty.DORSAL_HUMP to 4f, Rhinoplasty.TIP_ROTATION to -5f, Rhinoplasty.TIP_PROJECTION to -3f),
        )
        for (mirror in listOf(false, true)) {
            for (v in presets) {
                val mesh = GridWarp().build(region, assertNotNull(rhinoplasty.profileField(profile(mirror), v)))
                assertTrue(mesh.deformed)
                // The presets are tuned for the template method (C2); here they may need a little guard.
                assertTrue(mesh.foldScale >= 0.95f, "the guard took ${(1 - mesh.foldScale) * 100} % of preset $v")
            }
            for (v in limits) {
                val mesh = GridWarp().build(region, assertNotNull(rhinoplasty.profileField(profile(mirror), v)))
                assertTrue(mesh.foldScale >= 0.9f, "the guard took ${(1 - mesh.foldScale) * 100} % of $v")
            }
        }
    }
}
