# Pinned iXBRL taxonomy cache

`taxonomy-cache.tgz` is the complete Arelle web-cache closure needed by the
qualification corpus. It contains the versioned FRC FRS 102 2023 and HMRC
computational-taxonomy 2024 entry points and their XBRL/W3C dependencies. CI
extracts it into Arelle's cache and validates with `ARELLE_OFFLINE=1`, so a
cold runner neither downloads nor silently changes taxonomy inputs.

Archive SHA-256:

```text
1765943804818e16622fca41e658eb296e5db237ac8276abdac49a1d8560914c
```

When either entry point changes, populate an empty Arelle cache by running all
nine qualification documents online with the newly pinned versions, review
the downloaded closure, replace this archive, update the checksum and CI cache
key, regenerate `src/testing/ixbrl-coverage-certificate.json`, then run the
suite offline before committing.
