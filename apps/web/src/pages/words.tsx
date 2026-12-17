// What the words in this application mean: each with what it is and an example.
import { Link } from "react-router";
import { Page, Section } from "@/components/rows";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CONTENT_KINDS } from "@/lib/api";
import { KINDS, kindWhere, NAV, WORDS } from "@/lib/words";

/** The ten kinds of lore entry, each with an example. Also shown on the Lore page. */
export function KindsTable() {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-40">Kind</TableHead>
          <TableHead>What it is</TableHead>
          <TableHead>For example</TableHead>
          <TableHead>What is done with it</TableHead>
          <TableHead>Where it applies</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {CONTENT_KINDS.map((kind) => (
          <TableRow key={kind}>
            <TableCell className="align-top font-medium whitespace-normal">
              <Link className="underline-offset-4 hover:underline" to={`/lore/new?kind=${kind}`} title={`Write a ${KINDS[kind].label}`}>
                {KINDS[kind].label}
              </Link>
            </TableCell>
            <TableCell className="align-top whitespace-normal">{KINDS[kind].what}</TableCell>
            <TableCell className="align-top whitespace-normal text-muted-foreground">{KINDS[kind].example}</TableCell>
            <TableCell className="align-top whitespace-normal text-muted-foreground">{KINDS[kind].use}</TableCell>
            <TableCell className="align-top whitespace-normal text-muted-foreground">{kindWhere(kind)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function WordsPage() {
  return (
    <Page title="What the words mean" hint="This application's own words, each with what it is and an example.">
      <Section title="The pages">
        <Card>
          <CardContent className="flex flex-col gap-4">
            {NAV.map((group) => (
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
                      <dd className="text-muted-foreground">{item.about}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </CardContent>
        </Card>
      </Section>
      {WORDS.map((group) => (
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
      <Section title="The kinds of lore entry">
        <Card>
          <CardContent>
            <KindsTable />
          </CardContent>
        </Card>
      </Section>
    </Page>
  );
}
