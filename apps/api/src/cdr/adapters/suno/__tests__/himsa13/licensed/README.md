# Licensed HIMSA 1.3 sample pack

These files are the licensed HIMSA 1.3 audiometric sample pack Arrow purchased. They are official reference data. A test may use made-up results. It may not use made-up official reference data.

## HIMSA licence citation (further review needed)

> **Note:** Further review is needed to confirm the exact agreement/order reference and external document storage location below before merge.

1. **Licensor:** HIMSA II K/S (HIMSA Inc., USA administrative office).
2. **Product and archive provenance:** HIMSA Noah ES certification audiogram test-record pack, edition 1.3, archive `TestAudRecordsJuly9_2027.zip`, size `26,653,379` bytes, archive SHA-256 `91e0abb75d64cc36566e9b1f9b80030aa5efe4b5314b0fe9a6698e4a5de6433c`, received `2026-11-10`. Of the `128` committed pack files (`8181cc6d`, tree `d141c84b`), `95` files (`.xml`, `.bin`, `.nhax`, `.nha`, `.txt`) are byte-identical to `TestAudRecordsJuly9_2027.zip`'s members, and the `33` Office files (`32` `.docx` and `1` `.doc`, carried only and never parsed) retain the SharePoint document-library metadata delta documented in Blackhat's AC8 re-scan (`7a39c031`), accepted as-is by Mark on `2026-11-12` at `2:35 PM CT` (`3aec083c`: "Keep the 33 SharePoint-modified Office files as they are.").
3. **How Arrow holds it:** Signed and paid HIMSA membership (Arrow Audiology, HIMSA manufacturer code `251`, issued `2026-09-01`).
4. **Agreement / order reference and date:** HIMSA Membership Agreement (manufacturer code `251`, issued `2026-09-01`; exact invoice/agreement reference — further review needed).
5. **Where Arrow keeps the agreement:** Arrow-managed corporate legal and compliance records outside this repository (exact SharePoint/filing path — further review needed).
6. **Scope:** Internal build and automated test verification of Quiver software sold by Arrow Audiology. Mark, 2026-10-20: "we are not ever building medical software against made up standards. we do not need contract permission to have our agents use licensed product we purchased to build software we sell." Refinement (2026-10-20 8:38 AM CT): a test may fake results in a test environment, and may not fake official reference data.

## Privacy and repository controls

Mark, 2026-11-10 3:37 PM CT: "these files are sample/test data provided by HIMSA. all the data in them is fake even though they look real. there is no PHI issue here."

The pack is in this folder unmodified from the scanned `8181cc6d` tree. Nothing was stripped. The `.nhax` files stay.

This pack must never be in a public or forked repo. Quiver stays private. Collaborators, CI runners, Cursor cloud agents, and the rx indexes on the agent box may use it.

Privacy and collaborator check: \_\_\_\_ (Mark, at fixture PR merge).
