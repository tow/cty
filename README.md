# Captures for tow/cty pull request 26

Never merge this branch. Commit shown: `24bdefffab7c69fd41e2b87ced32d2802e801bfc` for the Windows "after" pictures and the first video, with the same app code in the Windows runs except where noted. The company is made up.

## Real Windows, before and after

![Before and after on Windows](windows-before-and-after.png)

The export "after" picture comes from run 53013853854, before Show the folder was fixed. The export code is the same in the final commit.

## Exporting on Linux

It opens a return, exports it to `/tmp/away`, then exports to a full disk, which fails and says why.

![Exporting on Linux](linux-export-video.gif)

[The same as a video](linux-export-video.mp4)

| Exported | Failed: the disk is full |
|---|---|
| ![Exported](linux-exported.png) | ![Failed](linux-failed.png) |

The old "Exported to" line above the error is an older fault, fixed below.

## Two smaller export faults, before and after

"After" and the video show `a171eb170906cce488f244293c92cdcdcf5d1064`, on Linux. "Before" shows `24bdefffab7c69fd41e2b87ced32d2802e801bfc`.

![A company name starting with a full stop, and a failed export after a good one](small-faults-before-and-after.png)

![The same steps after the fixes](small-faults-video.gif)

[The same as a video](small-faults-video.mp4)
