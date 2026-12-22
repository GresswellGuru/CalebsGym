# Recovery acceptance after build 20062

The reported physical build exposed programme setup during everyday recovery capture and selected an incorrect reference routine. This follow-up keeps capture independent of clinical programme eligibility. Clinical authorisation and existing records remain governed by the versioned prescription.

## Synthetic regression and device checklist

- [ ] On Home with an account and existing routines but no coaching events or prescription, open Review recovery. Select pain and swelling and save while offline. Observe the saved symptoms and time, with the missing-prescription message.
- [ ] Close and reopen Review recovery. The observation is visible. No workout is generated and no configuration sheet appears.
- [ ] Open Adaptive workout independently. Update the observation, choose time and equipment, and save even with invalid custom duration. Generate should hold recommendations when the prescription is absent, held or expired. The hold reason is distinct from observation persistence.
- [ ] Force-stop and reopen offline. Confirm the observation survives. Reconnect, sync and read the same observation through Personal HQ.
- [ ] Open existing routines and record truthful actuals through native logging. Check history and permissions after the update.
- [ ] Open Settings → Review rehabilitation programme only when reviewing confirmed instructions. Link existing level routines. Verify the unsplit Level 1 routine and each Level 2/3 Daily/Alternate block's routine ID, level and actual target in the native routine editor. Full reference/template routines are excluded from automatic linking. Ambiguous role matches require selection; check no duplicate routine ID is scheduled within a stage.
- [ ] Review the compact stage summaries; expand clinical instructions, individual stages and routine details only when needed. Confirm only valid clinician instructions. Missing approvals, dates, anchors, freshness, or dose stay unresolved. Existing records are preserved until a valid reviewed revision is explicitly confirmed.
- [ ] Check narrow portrait viewport, touch targets, contrast and horizontal overflow, including the actual S22. Test in-place upgrade, pairing, native persistence, Health Connect permissions and sync.

The automated Home regression covers both entry points, missing, held and expired prescriptions, existing routines, independent save, reopen and reference exclusion. The simulated native storage test verifies immediate persistence and offline restore/merge. The public Personal HQ review tool can preview stages with existing routine IDs; it cannot approve or activate a clinical prescription. Use Personal HQ personal routine editing only for explicitly authorised routine changes; review clinical revisions through the authenticated settings workflow. No live clinical configuration is inferred from names or applied by this release.

Physical acceptance is pending until each relevant item is exercised on the S22.
