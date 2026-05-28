//! The Sharia ruleset, applied over the categorized exposures discovered in the
//! wallet activity. Kept simple and auditable; matches the docs/threat-model.md
//! description so a reviewer can confirm the logic by reading either side.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Verdict {
    Halal = 0,
    Haram = 1,
    Inconclusive = 2,
}

// Category codes — must stay in sync with packages/shared-types/src/index.ts.
const CAT_HALAL: u8 = 0;
const CAT_RIBA: u8 = 1;
const CAT_MAYSIR: u8 = 2;
const CAT_GHARAR: u8 = 3;
const CAT_PROHIBITED_IND: u8 = 4;
const CAT_MIXER: u8 = 5;
const CAT_UNKNOWN: u8 = 6;

#[inline]
fn is_haram(cat: u8) -> bool {
    matches!(
        cat,
        CAT_RIBA | CAT_MAYSIR | CAT_GHARAR | CAT_PROHIBITED_IND | CAT_MIXER
    )
}

/// Decide the verdict from the categorized exposures.
///
/// Priority: HARAM dominates UNKNOWN dominates HALAL.
/// A wallet with any haram exposure is HARAM regardless of other holdings.
/// A wallet with unlabeled holdings above the dust threshold is INCONCLUSIVE.
/// Otherwise HALAL.
pub fn apply_ruleset(observed: &[u8], unknown_above_dust: bool) -> Verdict {
    if observed.iter().copied().any(is_haram) {
        return Verdict::Haram;
    }
    if unknown_above_dust || observed.iter().any(|&c| c == CAT_UNKNOWN) {
        return Verdict::Inconclusive;
    }
    Verdict::Halal
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_halal_is_halal() {
        assert_eq!(apply_ruleset(&[CAT_HALAL, CAT_HALAL], false), Verdict::Halal);
    }

    #[test]
    fn any_haram_is_haram() {
        assert_eq!(apply_ruleset(&[CAT_HALAL, CAT_RIBA], false), Verdict::Haram);
        assert_eq!(apply_ruleset(&[CAT_MIXER], true), Verdict::Haram);
    }

    #[test]
    fn unknown_above_dust_is_inconclusive() {
        assert_eq!(apply_ruleset(&[CAT_HALAL], true), Verdict::Inconclusive);
    }

    #[test]
    fn empty_with_no_dust_is_halal() {
        assert_eq!(apply_ruleset(&[], false), Verdict::Halal);
    }
}
