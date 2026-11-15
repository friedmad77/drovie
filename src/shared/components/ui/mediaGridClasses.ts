/**
 * Grid layout for request cards on a full page (Requests › Queue), sized like the Home
 * shelf cards (9rem phone, 11rem up). Cards keep their fixed shelf width class, so the
 * grid overrides child widths, and an expanded episode group spans the whole row.
 */
export const REQUEST_CARD_GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3 sm:gap-4 pb-2 pt-1 px-1 [&>*]:!w-auto [&>[data-expanded]]:col-span-full';

export const REQUEST_CARD_SHELF = 'flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide pb-2 pt-1 px-1';
