import CustomerWorkbookImportSection from './CustomerWorkbookImportSection';
import './AdminSystem.css';

export default function CustomerWorkbookMaintenancePage({ onDataChanged }) {
  return (
    <main className="adm-page" aria-labelledby="customer-workbook-maintenance-title">
      <header className="adm-toolbar">
        <div>
          <h2 id="customer-workbook-maintenance-title">客户数据导入</h2>
          <span>销售回款 · 试用转正式 · 独立退款</span>
        </div>
      </header>
      <CustomerWorkbookImportSection onDataChanged={onDataChanged} />
    </main>
  );
}
