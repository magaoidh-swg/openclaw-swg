// What the words in this application mean: each with what it is and an example.
import { Link } from "react-router";
import { Page, Section } from "@/components/rows";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { useAccess, useHas } from "@/lib/server";
import { useLoad } from "@/lib/live";
import { aboutFor } from "@/lib/nav";
import { ARC_FACTS, KIND_GROUPS, KIND_PARTS, KINDS, kindWhere, NAV, TESTER_WORDS, WORD_NEEDS, WORDS } from "@/lib/words";

/** The ten kinds of lore entry, each in its four parts (kinds.ts), and an arc said exactly. Also shown on the Lore page. */
export function KindsTable() {
  return (
    <div className="flex flex-col gap-4">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-32">Kind</TableHead>
            {KIND_PARTS.map((part) => (
              <TableHead key={part.key}>{part.label}</TableHead>
            ))}
            <TableHead>Where it applies</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {KIND_GROUPS.flatMap((group) => [
            <TableRow key={group.title}>
              <TableCell colSpan={KIND_PARTS.length + 2} className="bg-muted/50 text-xs font-medium text-muted-foreground">
                {group.title}
              </TableCell>
            </TableRow>,
            ...group.kinds.map((kind) => (
              <TableRow key={kind}>
                <TableCell className="align-top font-medium whitespace-normal">
                  <Link className="underline-offset-4 hover:underline" to={`/lore/new?kind=${kind}`} title={`Write a ${KINDS[kind].label}`}>
                    {KINDS[kind].label}
                  </Link>
                </TableCell>
                {KIND_PARTS.map((part) => (
                  <TableCell key={part.key} className={`align-top whitespace-normal ${part.key === "what" ? "" : "text-muted-foreground"}`}>
                    {KINDS[kind][part.key]}
                  </TableCell>
                ))}
                <TableCell className="align-top whitespace-normal text-muted-foreground">{kindWhere(kind)}</TableCell>
              </TableRow>
            )),
          ])}
        </TableBody>
      </Table>
      <div className="flex flex-col gap-2 text-sm">
        <div className="font-medium">An arc, exactly</div>
        <dl className="grid gap-x-4 gap-y-2 md:grid-cols-[12rem_1fr]">
          {ARC_FACTS.map((fact) => (
            <div key={fact.label} className="contents">
              <dt className="font-medium">{fact.label}</dt>
              <dd className="text-muted-foreground">{fact.text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export function WordsPage() {
  const there = useHas();
  const pages = NAV.map((g) => ({ ...g, items: g.items.filter((i) => there(i.needs)).map((i) => ({ ...i, ...(i.tabs ? { tabs: i.tabs.filter((tab) => there(tab.needs)) } : {}) })) })).filter((g) => g.items.length);
  const modes = useLoad(() => api.modes().catch(() => undefined), []);
  const tester = Boolean(modes.data?.modes.some((m) => m.name === "qa" && m.testCharacters));
  const access = useAccess();
  const words = WORDS.map((g) => ({ ...g, words: g.words.filter((x) => there(WORD_NEEDS[x.word]) && (tester || !TESTER_WORDS.includes(x.word))) })).filter((g) => g.words.length);
  return (
    <Page title="What the words mean" hint="The words this application's pages use, each with what it is and an example: first the pages themselves, then everything else, grouped. Only what this server has is listed.">
      <Section title="The pages">
        <Card>
          <CardContent className="flex flex-col gap-4">
            {pages.map((group) => (
              <div key={group.group} className="flex flex-col gap-1">
                <div className="text-sm font-medium">
                  {group.group} <span className="font-normal text-muted-foreground">: {group.about}</span>
                </div>
                <dl className="grid gap-x-4 gap-y-1 text-sm md:grid-cols-[12rem_1fr]">
                  {group.items.flatMap((item) => [item, ...(item.tabs ?? []).map((t) => ({ ...t, label: `${item.label}: ${t.label}` }))]).map((item) => (
                    <div key={item.to} className="contents">
                      <dt>
                        <Link className="underline underline-offset-4" to={item.to}>
                          {item.label}
                        </Link>
                      </dt>
                      <dd className="text-muted-foreground">{aboutFor(item, there, modes.data ? tester : undefined, access)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </CardContent>
        </Card>
      </Section>
      {words.map((group) => (
        <Section key={group.group} title={group.group}>
          <Card>
            <CardContent>
              <dl className="grid gap-x-4 gap-y-3 text-sm md:grid-cols-[14rem_1fr]">
                {group.words.map((w) => (
                  <div key={w.word} className="contents">
                    <dt className="font-medium">{w.word}</dt>
                    <dd className="text-muted-foreground">{w.means}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        </Section>
      ))}
      {there("lore") ? (
        <Section title="The kinds of lore entry">
          <Card>
            <CardContent>
              <KindsTable />
            </CardContent>
          </Card>
        </Section>
      ) : null}
    </Page>
  );
}
