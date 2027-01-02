/**
 * What the owner is told when the file they picked with Open isn't opened
 * (decisions.md D14 for the wording). It stands in a window of its own, over
 * whatever they were doing.
 */

export const NOT_OPENED_TITLE = "The file wasn't opened";

/** The last thing said, whatever went wrong. */
export const STILL_AS_IT_WAS = "The return you're working on hasn't changed.";

export const NOT_OPENED = {
  unreadable: `CTY couldn't read the file. Check that it's still there and that you're allowed to open it. ${STILL_AS_IT_WAS}`,
  unusable: `CTY couldn't open the file. It may be damaged, or it may not be a return saved by CTY. Look for a file called return.cty in a folder you exported. ${STILL_AS_IT_WAS}`,
  newer: `CTY couldn't open the file. A newer version of CTY saved it. Download the latest version from datamediate.com/cty, then open the file again. ${STILL_AS_IT_WAS}`,
} as const;
