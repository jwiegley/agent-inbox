// The sessions under the hosts (S10.1, S11; the look-and-feel addendum,
// 4.8): one table of the look, of four columns. By host it has a body for
// each host, under a heading row with the host's line and, after its rows,
// the button of its stopped group with that group's rows while it is open;
// under any other order it has one body, the run. Where the table offers
// its sorts, its head row holds them: three heads that sort, each a row
// button of the look in its own head, which says how it stands, and the
// sessions' own head between them. Where it offers none the head is not
// drawn. How the same rows are laid out at each width is the sheet's.
//
// It draws the sections core made (core/side/fleetScreen.ts) and decides
// nothing: which columns there are, which sort a head is of and how it
// stands are core's. It is a function of its props and keeps nothing.
import type { VNode } from "preact";
import { FLEET_COLUMNS, sectionKey, sortStands } from "../../core/side/fleetScreen";
import type { FleetSection } from "../../core/side/fleetScreen";
import type { FleetRow } from "../../core/side/rows";
import { sameTarget } from "../../core/side/sections";
import type { FleetRowTarget, FleetSort } from "../../core/side/sections";
import { Button } from "../look/Button";
import { SessionRow } from "./SessionRow";

// The test id of the head that sorts by each order.
const SORT_TESTID: { readonly [sort in FleetSort]: string } = { host: "sort-host", status: "sort-status", lastActivity: "sort-activity" };

// The class of each column's cells, by the order its head sorts by, and of the sessions' own: where each stands in a row is the sheet's.
const CELL: { readonly [sort in FleetSort]: string } = { status: "fleet-cell--status", host: "fleet-cell--host", lastActivity: "fleet-cell--age" };
const SESSION_CELL = "fleet-cell--session";

export interface SessionsTableProps {
  // The hosts' sections, or the one run.
  sections: readonly Extract<FleetSection, { type: "host" | "run" }>[];
  // The order that stands, and whether the table offers its sorts.
  sort: FleetSort;
  sortOffered: boolean;
  // The selected row; null while none is.
  selected: FleetRowTarget | null;
  // The zone the ages' exact forms are read in.
  timeZone: string;
  onSort: (sort: FleetSort) => void;
  // Opens the stopped group of a host, or closes it.
  onToggleGroup: (host: string) => void;
  onOpen: (target: FleetRowTarget) => void;
  // The list's rows wait their settle time (FleetList's `settling`).
  settling?: boolean;
}

export function SessionsTable({ sections, sort, sortOffered, selected, timeZone, onSort, onToggleGroup, onOpen, settling }: SessionsTableProps): VNode {
  const columns = FLEET_COLUMNS.length;
  const rowsOf = (rows: readonly FleetRow[]): VNode[] => rows.map((row) => (
    <SessionRow key={row.id} row={row} selected={sameTarget({ type: "session", id: row.id }, selected)} timeZone={timeZone} onOpen={onOpen} settling={settling} />
  ));
  return (
    <table class="table fleet-table">
      {sortOffered && (
        <thead>
          <tr>
            {FLEET_COLUMNS.map((column) => {
              const by = column.sort;
              if (by === null) return <th key={column.title} scope="col" class={SESSION_CELL}>{column.title}</th>;
              return (
                <th key={column.title} scope="col" class={CELL[by]} aria-sort={sortStands(sort, by)}>
                  <Button variants={["row"]} icon="sort" testid={SORT_TESTID[by]} onClick={() => onSort(by)}>{column.title}</Button>
                </th>
              );
            })}
          </tr>
        </thead>
      )}
      {sections.map((section) => {
        const key = sectionKey(section);
        if (section.type === "run") return <tbody key={key} data-testid="fleet-section" data-section={key}>{rowsOf(section.rows)}</tbody>;
        const stopped = section.stopped;
        return (
          <tbody key={key} data-testid="fleet-section" data-section={key}>
            <tr class="fleet-heading">
              <td class={SESSION_CELL} colSpan={columns}>
                <h2 class="run-head label" data-testid="fleet-section-title" tabindex={-1}>{section.title}</h2>
              </td>
            </tr>
            {section.line !== null && (
              <tr>
                <td colSpan={columns}>
                  <span class="row-mark" data-testid="host-line">{section.line}</span>
                </td>
              </tr>
            )}
            {rowsOf(section.rows)}
            {stopped !== null && (
              <tr>
                <td class={SESSION_CELL} colSpan={columns}>
                  <Button variants={["row"]} expanded={stopped.open} testid="stopped-group" data={{ host: section.name }} onClick={() => onToggleGroup(section.name)}>
                    {stopped.title}
                  </Button>
                </td>
              </tr>
            )}
            {stopped !== null && rowsOf(stopped.rows)}
          </tbody>
        );
      })}
    </table>
  );
}
