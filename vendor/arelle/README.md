# Pinned iXBRL taxonomy cache

`taxonomy-cache.tgz` is the complete Arelle web-cache closure needed by the
qualification corpus. It contains the versioned FRC 2025 FRS 102 and DPL
entry points and their XBRL/W3C dependencies. HMRC's computational taxonomy
2025 is not here: HMRC hosts it only as a package, `vendor/taxonomies/`, which
`scripts/arelle-batch.py` loads with `--packages`. CI
extracts it into Arelle's cache and validates with `ARELLE_OFFLINE=1`, so a
cold runner neither downloads nor silently changes taxonomy inputs.

Archive SHA-256:

```text
5d22987b931640a261bbb936f57d0a2a27ff4a8392761929dc299da11d5000ce
```

When either entry point changes, populate an empty Arelle cache by running all
nine qualification documents online with the newly pinned versions, review
the downloaded closure, replace this archive, update the checksum and CI cache
key, regenerate the iXBRL coverage certificate (the maintainers' factory), then run the
suite offline before committing.
