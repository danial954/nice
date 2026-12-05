package app.nice.core.common.text

/**
 * Which digit glyphs a piece of text should use.
 *
 * Persian UI text uses Persian digits (۰–۹). Technical read-outs (angles, millimetres) may use
 * Latin digits for a precise, instrument-like feel. Which one applies where is decided by the
 * theme, never hard-coded at the call site.
 */
enum class DigitSystem { PERSIAN, LATIN }

object DigitShaper {
    private const val LATIN_ZERO = '0'
    private const val PERSIAN_ZERO = '۰'
    private const val ARABIC_INDIC_ZERO = '٠'
    private const val PERSIAN_DECIMAL_SEPARATOR = '٫'
    private const val PERSIAN_THOUSANDS_SEPARATOR = '٬'

    /** Re-shapes every digit in [text] (Latin, Persian or Arabic-Indic) into [system]. */
    fun shape(text: String, system: DigitSystem): String {
        val out = StringBuilder(text.length)
        for (c in text) {
            val value = digitValue(c)
            out.append(
                if (value < 0) c
                else when (system) {
                    DigitSystem.PERSIAN -> PERSIAN_ZERO + value
                    DigitSystem.LATIN -> LATIN_ZERO + value
                },
            )
        }
        return out.toString()
    }

    /**
     * Formats [value] with [fractionDigits] decimals in [system].
     * Persian output uses the Persian decimal separator (٫).
     */
    fun formatDecimal(value: Double, fractionDigits: Int, system: DigitSystem): String {
        require(fractionDigits >= 0) { "fractionDigits must be >= 0" }
        val latin = java.math.BigDecimal.valueOf(value)
            .setScale(fractionDigits, java.math.RoundingMode.HALF_UP)
            .toPlainString()
        val shaped = shape(latin, system)
        return if (system == DigitSystem.PERSIAN) {
            shaped.replace('.', PERSIAN_DECIMAL_SEPARATOR).replace('-', '−')
        } else {
            shaped
        }
    }

    /** Formats an integer with thousands grouping, e.g. 12500000 -> ۱۲٬۵۰۰٬۰۰۰. */
    fun formatGrouped(value: Long, system: DigitSystem): String {
        val negative = value < 0
        val digits = kotlin.math.abs(value).toString()
        val separator = if (system == DigitSystem.PERSIAN) PERSIAN_THOUSANDS_SEPARATOR else ','
        val grouped = StringBuilder()
        digits.forEachIndexed { index, c ->
            if (index > 0 && (digits.length - index) % 3 == 0) grouped.append(separator)
            grouped.append(c)
        }
        val sign = if (negative) (if (system == DigitSystem.PERSIAN) "−" else "-") else ""
        return sign + shape(grouped.toString(), system)
    }

    private fun digitValue(c: Char): Int = when (c) {
        in '0'..'9' -> c - LATIN_ZERO
        in PERSIAN_ZERO..(PERSIAN_ZERO + 9) -> c - PERSIAN_ZERO
        in ARABIC_INDIC_ZERO..(ARABIC_INDIC_ZERO + 9) -> c - ARABIC_INDIC_ZERO
        else -> -1
    }
}
