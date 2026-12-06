import React from 'react';
import { DiscussionItem, DiscussionSubNode, DiscussionTable } from '../types';

export function hasSubNodeContent(node: DiscussionSubNode): boolean {
  if (node.title.trim() || (node.notes && node.notes.trim())) return true;
  if (node.tables && node.tables.length > 0) return true;
  if (node.children && node.children.some(hasSubNodeContent)) return true;
  return false;
}

export function hasDiscussionContent(item: DiscussionItem): boolean {
  if (item.topic.trim() || item.summary.trim()) return true;
  if (item.tables && item.tables.length > 0) return true;
  if (item.sub_items && item.sub_items.some(hasSubNodeContent)) return true;
  return false;
}

interface DiscussionTablePrintProps {
  table: DiscussionTable;
  darkSupported?: boolean;
}

const DiscussionTablePrint: React.FC<DiscussionTablePrintProps> = ({
  table,
  darkSupported = false,
}) => {
  const borderClass = darkSupported
    ? 'border-slate-400 dark:border-[#0f4950]'
    : 'border-slate-400';
  const cellBorderClass = darkSupported
    ? 'border-slate-300 dark:border-[#0f4950]'
    : 'border-slate-300';

  return (
    <div className="my-2 page-break-inside-avoid break-inside-avoid">
      {table.title && table.title.trim() && (
        <div
          className={`text-[11px] font-bold mb-1 ${
            darkSupported ? 'text-slate-800 dark:text-teal-100' : 'text-slate-800'
          }`}
        >
          {table.title}
        </div>
      )}
      <table className={`w-full border-collapse border ${borderClass} text-[11px]`}>
        <thead>
          <tr
            className={`font-bold ${
              darkSupported
                ? 'bg-slate-100 dark:bg-[#031e21] text-slate-900 dark:text-white'
                : 'bg-slate-100 text-slate-900'
            }`}
          >
            {table.headers.map((header, hIdx) => (
              <th
                key={hIdx}
                className={`border ${borderClass} py-1 px-2 text-left`}
              >
                {header || `Kolom ${hIdx + 1}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, rIdx) => (
            <tr key={rIdx}>
              {table.headers.map((_, cIdx) => (
                <td
                  key={cIdx}
                  className={`border ${cellBorderClass} py-1 px-2 align-top ${
                    darkSupported ? 'text-slate-800 dark:text-teal-100' : 'text-slate-800'
                  }`}
                >
                  {row[cIdx] ?? ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

interface SubNodeListPrintProps {
  nodes: DiscussionSubNode[];
  prefix: string;
  depth: number;
  darkSupported?: boolean;
}

const SubNodeListPrint: React.FC<SubNodeListPrintProps> = ({
  nodes,
  prefix,
  depth,
  darkSupported = false,
}) => {
  const visibleNodes = nodes.filter(hasSubNodeContent);
  if (visibleNodes.length === 0) return null;

  return (
    <div
      className={`mt-1.5 space-y-1.5 pl-3.5 border-l ${
        darkSupported
          ? 'border-slate-300 dark:border-[#0f4950]'
          : 'border-slate-300'
      }`}
    >
      {visibleNodes.map((node, idx) => {
        const numberLabel = `${prefix}.${idx + 1}`;
        return (
          <div key={node.id} className="space-y-1">
            <div
              className={`leading-snug ${
                darkSupported ? 'text-slate-900 dark:text-teal-50' : 'text-slate-900'
              }`}
            >
              <span className="font-mono font-bold mr-1.5 tabular-nums">
                {numberLabel}
              </span>
              <span className={depth <= 1 ? 'font-semibold' : 'font-medium'}>
                {node.title || 'Sub-Pembahasan'}
              </span>
            </div>
            {node.notes && node.notes.trim() && (
              <p
                className={`leading-relaxed whitespace-pre-line pl-1 ${
                  darkSupported ? 'text-slate-700 dark:text-teal-200/90' : 'text-slate-700'
                }`}
              >
                {node.notes}
              </p>
            )}
            {node.tables && node.tables.length > 0 && (
              <div className="pl-1">
                {node.tables.map((tbl) => (
                  <DiscussionTablePrint
                    key={tbl.id}
                    table={tbl}
                    darkSupported={darkSupported}
                  />
                ))}
              </div>
            )}
            {node.children && node.children.length > 0 && (
              <SubNodeListPrint
                nodes={node.children}
                prefix={numberLabel}
                depth={depth + 1}
                darkSupported={darkSupported}
              />
            )}
          </div>
        );
      })}
    </div>
  );
};

interface DiscussionOutlinePrintProps {
  discussionItems: DiscussionItem[];
  darkSupported?: boolean;
  emptyText?: string;
}

export const DiscussionOutlinePrint: React.FC<DiscussionOutlinePrintProps> = ({
  discussionItems,
  darkSupported = false,
  emptyText = 'Belum ada rincian bahasan tertulis.',
}) => {
  const validItems = discussionItems.filter(hasDiscussionContent);

  if (validItems.length === 0) {
    return (
      <p className={darkSupported ? 'text-slate-500 dark:text-teal-300/80 italic' : 'text-slate-500 italic'}>
        {emptyText}
      </p>
    );
  }

  return (
    <div className="space-y-2.5 text-xs">
      {validItems.map((item, idx) => {
        const topNumber = `${idx + 1}`;
        return (
          <div key={item.id} className="space-y-1">
            <div
              className={`font-bold ${
                darkSupported ? 'text-slate-900 dark:text-white' : 'text-slate-900'
              }`}
            >
              <span className="font-mono tabular-nums mr-1.5">{topNumber}.</span>
              <span>{item.topic || 'Topik Pembahasan'}</span>
              {item.presenter ? (
                <span
                  className={`font-normal ml-1.5 ${
                    darkSupported ? 'text-slate-600 dark:text-teal-300' : 'text-slate-600'
                  }`}
                >
                  ({item.presenter})
                </span>
              ) : null}
            </div>

            {item.summary && item.summary.trim() && (
              <p
                className={`leading-relaxed whitespace-pre-line pl-4 ${
                  darkSupported ? 'text-slate-800 dark:text-teal-100' : 'text-slate-800'
                }`}
              >
                {item.summary}
              </p>
            )}

            {item.tables && item.tables.length > 0 && (
              <div className="pl-4">
                {item.tables.map((tbl) => (
                  <DiscussionTablePrint
                    key={tbl.id}
                    table={tbl}
                    darkSupported={darkSupported}
                  />
                ))}
              </div>
            )}

            {item.sub_items && item.sub_items.length > 0 && (
              <div className="pl-4">
                <SubNodeListPrint
                  nodes={item.sub_items}
                  prefix={topNumber}
                  depth={1}
                  darkSupported={darkSupported}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
