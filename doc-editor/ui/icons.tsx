// The editor's icons: line drawings on a 20 px square, their strokes the text's colour. Pi's own icon set has no signs
// for formatting, lists or tables.

import type { ReactNode } from "react";

/** An icon as a component, for menus and buttons. */
export type Icon = () => ReactNode;

function line(name: string, d: string, extra?: ReactNode): Icon {
	const Drawn = () => (
		<svg
			aria-hidden="true"
			data-doc-icon={name}
			fill="none"
			height="20"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth="1.5"
			viewBox="0 0 20 20"
			width="20"
		>
			<path d={d} />
			{extra}
		</svg>
	);
	return Drawn;
}

const dots = (points: readonly (readonly [number, number])[], r = 1) => (
	<g fill="currentColor" stroke="none">
		{points.map(([cx, cy]) => (
			<circle cx={cx} cy={cy} key={`${cx} ${cy}`} r={r} />
		))}
	</g>
);

export const BoldIcon = line("bold", "M6.5 4h4.25a3 3 0 0 1 0 6H6.5zM6.5 10h5a3 3 0 0 1 0 6h-5z");
export const ItalicIcon = line("italic", "M8.5 4h5M6.5 16h5M11.25 4 8.75 16");
export const UnderlineIcon = line("underline", "M6 3.5v5.25a4 4 0 0 0 8 0V3.5M5 16.5h10");
export const StrikeIcon = line(
	"strike",
	"M4 10h12M13.5 6.5C13 5 11.7 4 10 4 7.9 4 6.5 5.2 6.5 6.8M6.3 13.2C6.8 15 8.2 16 10 16c2.2 0 3.7-1.2 3.7-3 0-.5-.1-.9-.3-1.3",
);
export const SuperscriptIcon = line(
	"superscript",
	"m4 7 6 8M10 7l-6 8M13 4.6c.2-.9 1-1.4 1.8-1.4 1 0 1.7.6 1.7 1.5 0 1.3-3.4 2.3-3.4 3.8h3.5",
);
export const SubscriptIcon = line(
	"subscript",
	"m4 4 6 8M10 4l-6 8M13 12.6c.2-.9 1-1.4 1.8-1.4 1 0 1.7.6 1.7 1.5 0 1.3-3.4 2.3-3.4 3.8h3.5",
);
export const BracesIcon = line(
	"braces",
	"M7.5 4C6 4 5.5 4.7 5.5 6v2c0 1.2-.6 2-2 2 1.4 0 2 .8 2 2v2c0 1.3.5 2 2 2M12.5 4c1.5 0 2 .7 2 2v2c0 1.2.6 2 2 2-1.4 0-2 .8-2 2v2c0 1.3-.5 2-2 2",
);
export const ClearIcon = line("clear", "M5.5 4h9M10 4 8.5 11M4 16.5h6M12.5 12.5l4 4M16.5 12.5l-4 4");
export const BulletsIcon = line(
	"bullets",
	"M8 5h9M8 10h9M8 15h9",
	dots([
		[3.75, 5],
		[3.75, 10],
		[3.75, 15],
	]),
);
export const NumbersIcon = line(
	"numbers",
	"M9 5h8M9 10h8M9 15h8M3 3.8l1.3-.8v4M2.9 12.9c.1-.7.7-1.1 1.3-1.1.8 0 1.3.5 1.3 1.1 0 1-2.6 1.7-2.6 3.1h2.7",
);
export const ChecklistIcon = line(
	"checklist",
	"M9.5 5.5H17M9.5 14.5H17M2.8 5.6l1.5 1.5 2.9-3.3",
	<circle cx="4.9" cy="14.5" r="1.9" />,
);
export const ToggleIcon = line("toggle", "M9 5.5h8M9 14.5h8M3.5 3.4l2.3 2.1-2.3 2.1M3.5 12.4l2.3 2.1-2.3 2.1");
export const AlignLeftIcon = line("align-left", "M3.5 5h13M3.5 10h8M3.5 15h11");
export const AlignCenterIcon = line("align-center", "M3.5 5h13M6 10h8M4.5 15h11");
export const AlignRightIcon = line("align-right", "M3.5 5h13M8.5 10h8M5.5 15h11");
export const LinkIcon = line(
	"link",
	"M8.6 11.4a3 3 0 0 0 4.3 0l2.7-2.7a3 3 0 0 0-4.3-4.3l-1 1M11.4 8.6a3 3 0 0 0-4.3 0l-2.7 2.7a3 3 0 0 0 4.3 4.3l1-1",
);
export const UnlinkIcon = line(
	"unlink",
	"m11 5 .7-.7a3 3 0 0 1 4.3 4.3l-1.8 1.8M9 15l-.7.7a3 3 0 0 1-4.3-4.3l1.8-1.8M4 4l12 12",
);
export const ReactIcon = line(
	"react",
	"M16.2 9.8a6.5 6.5 0 1 1-6-6M15.2 2.5v4.5M13 4.75h4.5M7.3 11.8c.6 1 1.6 1.6 2.7 1.6s2.1-.6 2.7-1.6",
	dots(
		[
			[7.7, 8.6],
			[12.2, 8.6],
		],
		0.9,
	),
);
export const CommentIcon = line(
	"comment",
	"M10 3.25a6.75 6.75 0 1 1 0 13.5H4.25a1 1 0 0 1-1-1V10A6.75 6.75 0 0 1 10 3.25z",
);
export const TableIcon = line(
	"table",
	"M5.5 3.5h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM3.5 7.8h13M3.5 12.2h13M7.8 3.5v13",
);
export const MediaIcon = line(
	"media",
	"M5 3.25h6a1.75 1.75 0 0 1 1.75 1.75v6A1.75 1.75 0 0 1 11 12.75H5A1.75 1.75 0 0 1 3.25 11V5A1.75 1.75 0 0 1 5 3.25zM3.5 9.2l2.1-1.9 4.9 5.2M15 7.3a1.75 1.75 0 0 1 1.75 1.7v6A1.75 1.75 0 0 1 15 16.75H9A1.75 1.75 0 0 1 7.3 15",
	dots([[9.7, 6.3]], 0.95),
);
export const PlusIcon = line("plus", "M10 4v12M4 10h12");
export const MoreIcon = line(
	"more",
	"",
	dots(
		[
			[5, 10],
			[10, 10],
			[15, 10],
		],
		1.3,
	),
);
export const ImageIcon = line(
	"image",
	"M5.25 3.25h9.5a2 2 0 0 1 2 2v9.5a2 2 0 0 1-2 2h-9.5a2 2 0 0 1-2-2v-9.5a2 2 0 0 1 2-2zM3.5 12.7l3.4-3.2 7 7",
	<circle cx="12.6" cy="7.6" r="1.3" />,
);
export const VideoIcon = line(
	"video",
	"M4.75 4.25h10.5a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H4.75a1.5 1.5 0 0 1-1.5-1.5v-8.5a1.5 1.5 0 0 1 1.5-1.5zM3.25 7.5h13.5M3.25 12.5h13.5M7 4.25V7.5M10 4.25V7.5M13 4.25V7.5M7 12.5v3.25M10 12.5v3.25M13 12.5v3.25",
);
export const QuoteIcon = line("quote", "M4 3.5v13M8 5h7M8 10h8.5M8 15h7");
export const CodeIcon = line("code", "m6 6.5-3.5 3.5L6 13.5M14 6.5l3.5 3.5-3.5 3.5M11.2 4.5l-2.4 11");
export const DividerIcon = line("divider", "M4 10h12");
export const ContentsIcon = line("contents", "M3.5 5h13M3.5 10h13M3.5 15h6");
export const DropdownIcon = line(
	"dropdown",
	"M5 4.25h10a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7.5a2 2 0 0 1 2-2zM7.75 9l2.25 2.25L12.25 9",
);
export const DateIcon = line(
	"date",
	"M5.25 4.5h9.5a2 2 0 0 1 2 2v8.25a2 2 0 0 1-2 2h-9.5a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2zM3.25 9h13.5M7 2.75V4.5M13 2.75V4.5",
);
export const FootnoteIcon = line(
	"footnote",
	"M16.75 10.5V5.25a2 2 0 0 0-2-2h-9.5a2 2 0 0 0-2 2v9.5a2 2 0 0 0 2 2h5.25zM16.75 10.5h-4.25a2 2 0 0 0-2 2v4.25",
);
export const FormulaIcon = line("formula", "M14.5 5.5V4h-9L10 10l-4.5 6h9v-1.5");
export const FontsIcon = line("fonts", "M2.5 5.25V4h8.5v1.25M6.75 4v8.5M5.25 12.5h3M11 10V9h6.5v1M14.25 9v7");
export const ChevronDownIcon = line("chevron-down", "m6.5 8.25 3.5 3.5 3.5-3.5");
export const ChevronRightIcon = line("chevron-right", "m8.25 5.5 4.5 4.5-4.5 4.5");
export const CheckIcon = line("check", "m4 10.5 4 4 8-9.5");
export const PencilIcon = line(
	"pencil",
	"M12.9 4.1a1.8 1.8 0 0 1 2.6 0l.4.4a1.8 1.8 0 0 1 0 2.6l-8.3 8.3-4 1 1-4zM11.5 5.5l3 3",
);
export const SuggestIcon = line(
	"suggest",
	"M10 3.25a6.75 6.75 0 1 1 0 13.5H4.25a1 1 0 0 1-1-1V10A6.75 6.75 0 0 1 10 3.25zM11.3 7.2a1.15 1.15 0 0 1 1.6 1.6l-3.7 3.7-2.1.5.5-2.1z",
);
export const EyeIcon = line(
	"eye",
	"M2.5 10S5.2 5 10 5s7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5z",
	<circle cx="10" cy="10" r="2.1" />,
);
export const GripIcon = line(
	"grip",
	"",
	dots(
		[
			[7.5, 5],
			[12.5, 5],
			[7.5, 10],
			[12.5, 10],
			[7.5, 15],
			[12.5, 15],
		],
		1.2,
	),
);
export const TrashIcon = line(
	"trash",
	"M4 5.5h12M8 5.5V4h4v1.5M5.5 5.5l.7 10a1 1 0 0 0 1 1h5.6a1 1 0 0 0 1-1l.7-10M8.5 8.5v5M11.5 8.5v5",
);
export const DuplicateIcon = line(
	"duplicate",
	"M8.5 6.5h6a1.5 1.5 0 0 1 1.5 1.5v6.5a1.5 1.5 0 0 1-1.5 1.5h-6A1.5 1.5 0 0 1 7 14.5V8a1.5 1.5 0 0 1 1.5-1.5zM4.5 13H4V5.5A1.5 1.5 0 0 1 5.5 4H13v.5",
);
export const UpIcon = line("up", "M10 16V4.5M5.5 8.5 10 4l4.5 4.5");
export const DownIcon = line("down", "M10 4v11.5M5.5 11.5 10 16l4.5-4.5");
export const LeftIcon = line("left", "M16 10H4.5M8.5 5.5 4 10l4.5 4.5");
export const RightIcon = line("right", "M4 10h11.5M11.5 5.5 16 10l-4.5 4.5");
export const CollapseIcon = line("collapse", "m6.5 3.5 3.5 3.25 3.5-3.25M6.5 16.5l3.5-3.25 3.5 3.25M4 10h12");
export const ExpandIcon = line("expand", "m6.5 6.75 3.5-3.25 3.5 3.25M6.5 13.25l3.5 3.25 3.5-3.25M4 10h12");
export const DownloadIcon = line("download", "M10 3.5v9M6.5 9.5 10 13l3.5-3.5M4 16.5h12");
export const CopyIcon = DuplicateIcon;
export const MarkdownIcon = line(
	"markdown",
	"M4 5h12a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 15H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 5zM5.25 12.25v-4.5L7.25 10l2-2.25v4.5M13.25 7.75v4.5M11.5 10.5l1.75 1.75L15 10.5",
);
export const SendIcon = line("send", "M10 16V4.5M5.5 8.5 10 4l4.5 4.5");
export const CloseIcon = line("close", "m5.5 5.5 9 9M14.5 5.5l-9 9");
export const OpenIcon = line(
	"open",
	"M11.5 4H16v4.5M16 4l-7 7M14 11.5V15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3.5",
);
export const UndoIcon = line("undo", "M7 4.5 3.5 8 7 11.5M3.5 8H12a4.25 4.25 0 0 1 0 8.5H8");
export const RedoIcon = line("redo", "M13 4.5 16.5 8 13 11.5M16.5 8H8a4.25 4.25 0 0 0 0 8.5h4");
