export function FloorplanPicker({ value, items = [], onChange, onManage, compact = false }) {
  const selected = items.find((item) => String(item.id) === String(value));

  function handleChange(event) {
    const next = items.find((item) => String(item.id) === String(event.target.value));
    onChange?.({ id: next?.id ?? null, name: next?.name ?? "" });
  }

  return (
    <div className={`floorplan-select-box ${compact ? "compact" : ""}`}>
      <div className="floorplan-select-row">
        <select value={value ?? ""} onChange={handleChange}>
          <option value="">도면 선택 안 함</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>{item.name}</option>
          ))}
        </select>
        {onManage ? (
          <button type="button" onClick={onManage}>도면 추가</button>
        ) : null}
      </div>
      <p className="floorplan-select-note">
        {selected ? `선택된 도면: ${selected.name}` : "도면은 선택사항입니다. 선택하면 왼쪽 지도에 해당 이미지가 표시됩니다."}
      </p>
    </div>
  );
}
