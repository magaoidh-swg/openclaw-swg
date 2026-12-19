// The Feedback page's rules, without React: the words for a verdict and a subject, and where a
// subject is shown. No imports, so it is tested as it is (packages/web/feedback.test.ts).

export const VERDICT_WORDS: Record<string, string> = { good: "Good", not_good: "Not good", should_have_asked: "Should have asked" };

/** What a piece of feedback is about, in words: "ticket 41", "call 7", "a Studio reply". */
export function subjectWords(kind: string, subject: string): string {
  switch (kind) {
    case "ticket":
      return `ticket ${subject}`;
    case "story":
      return `the story ${subject}`;
    case "approval":
      return `call ${subject}`;
    case "studio_turn":
      return "a reply of the Writer";
    case "turn":
      return `turn ${subject}`;
    default:
      return `${kind} ${subject}`;
  }
}

/** The kind of thing a piece of feedback is about, as the list's select "About" says it. */
export function aboutWords(kind: string): string {
  switch (kind) {
    case "ticket":
      return "a ticket";
    case "story":
      return "a story";
    case "approval":
      return "a call an agent made";
    case "studio_turn":
      return "a reply of the Writer";
    case "turn":
      return "an answer an agent gave in game";
    default:
      return kind;
  }
}

/** Where the subject is shown in this application; undefined when it has no page of its own. */
export function subjectLink(kind: string, subject: string): string | undefined {
  switch (kind) {
    case "ticket":
      return `/tickets/${subject}`;
    case "story":
      return `/stories/${subject}`;
    case "approval":
      return "/approvals";
    case "studio_turn":
      return `/author/${subject.split(":")[0] ?? ""}`;
    case "turn":
      return `/turns#turn-${subject}`;
    default:
      return undefined;
  }
}
