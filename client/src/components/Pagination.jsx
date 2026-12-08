const getPageItems = (currentPage, totalPages) => {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  if (currentPage <= 4) return [1, 2, 3, 4, 5, "end-gap", totalPages];
  if (currentPage >= totalPages - 3) {
    return [1, "start-gap", totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }

  return [1, "start-gap", currentPage - 1, currentPage, currentPage + 1, "end-gap", totalPages];
};

export default function Pagination({
  page,
  totalPages,
  onPageChange,
  disabled = false,
  className = "",
}) {
  const safeTotalPages = Math.max(1, Number(totalPages) || 1);
  const safePage = Math.min(Math.max(1, Number(page) || 1), safeTotalPages);
  const pageItems = getPageItems(safePage, safeTotalPages);
  const changePage = (nextPage) => {
    onPageChange(nextPage);
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  };

  return (
    <nav className={`admin-pagination ${className}`.trim()} aria-label="Phân trang">
      <button
        type="button"
        className="pagination-direction"
        disabled={disabled || safePage <= 1}
        onClick={() => changePage(safePage - 1)}
      >
        Trước
      </button>

      <div className="pagination-pages">
        {pageItems.map((item) =>
          typeof item === "number" ? (
            <button
              type="button"
              className={`pagination-page${item === safePage ? " is-active" : ""}`}
              aria-label={`Trang ${item}`}
              aria-current={item === safePage ? "page" : undefined}
              disabled={disabled}
              key={item}
              onClick={() => changePage(item)}
            >
              {item}
            </button>
          ) : (
            <span className="pagination-ellipsis" aria-hidden="true" key={item}>…</span>
          ),
        )}
      </div>

      <button
        type="button"
        className="pagination-direction"
        disabled={disabled || safePage >= safeTotalPages}
        onClick={() => changePage(safePage + 1)}
      >
        Tiếp
      </button>
    </nav>
  );
}
