package app.nice.core.common.text

import kotlin.test.Test
import kotlin.test.assertEquals

class DigitShaperTest {

    @Test
    fun latinDigitsBecomePersian() {
        assertEquals("نسخه ۱۲۳۴۵۶۷۸۹۰", DigitShaper.shape("نسخه 1234567890", DigitSystem.PERSIAN))
    }

    @Test
    fun persianAndArabicDigitsBecomeLatin() {
        assertEquals("12 34", DigitShaper.shape("۱۲ ٣٤", DigitSystem.LATIN))
    }

    @Test
    fun nonDigitsAreUntouched() {
        assertEquals("mm°%", DigitShaper.shape("mm°%", DigitSystem.PERSIAN))
    }

    @Test
    fun decimalUsesPersianSeparator() {
        assertEquals("۳٫۵", DigitShaper.formatDecimal(3.5, 1, DigitSystem.PERSIAN))
        assertEquals("3.50", DigitShaper.formatDecimal(3.5, 2, DigitSystem.LATIN))
    }

    @Test
    fun decimalRoundsHalfUp() {
        assertEquals("2.1", DigitShaper.formatDecimal(2.05, 1, DigitSystem.LATIN))
        assertEquals("−۲", DigitShaper.formatDecimal(-2.0, 0, DigitSystem.PERSIAN))
    }

    @Test
    fun groupedNumbers() {
        assertEquals("۱۲٬۵۰۰٬۰۰۰", DigitShaper.formatGrouped(12_500_000, DigitSystem.PERSIAN))
        assertEquals("999", DigitShaper.formatGrouped(999, DigitSystem.LATIN))
        assertEquals("1,000", DigitShaper.formatGrouped(1000, DigitSystem.LATIN))
        assertEquals("-1,000", DigitShaper.formatGrouped(-1000, DigitSystem.LATIN))
    }
}
