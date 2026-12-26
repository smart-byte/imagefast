# Fixtures

All of these are made by a script for these tests, CC0 1.0. They hold seeded random numbers as samples and directories
with just the tags that the readers use; nothing in them is copied from a camera file.

| File | Content |
|---|---|
| `format4.rw2`, `format6-12.rw2`, `format6-14.rw2`, `format7.rw2`, `format8.rw2` | Panasonic format numbers 4, 6 with 12 and 14 bits, 7, and 8 in two strips |
| `stream.orf` | Olympus compression, from an encoder that kept the samples |
| `stream.pef` | Pentax compression with a table of codes in the maker note |
| `blocks1.srw`, `stream.srw`, `blocks3-0.srw`, `blocks3-7.srw` | Samsung compressions 1, 2 and 3, the last with options 0 and 7 |

The hashes in `fixtures_tests.blood` are those of what LibRaw 0.22.1 unpacks. It refuses files as small as `stream.orf`,
whose hash is that of the encoder's samples, and the two of the third Samsung compression, whose hashes only keep the
decoder from changing; the decoder itself was compared on camera files.
