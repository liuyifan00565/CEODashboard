import CustomerWorkbookImportSection from './CustomerWorkbookImportSection';
import './AdminSystem.css';

export default function CustomerWorkbookMaintenancePage({ onDataChanged }) {
  return (
    <main className="adm-page" aria-labelledby="customer-workbook-maintenance-title">
      <header className="adm-toolbar">
        <div>
          <h2 id="customer-workbook-maintenance-title">客户数据导入</h2>
          <span>业务管理员 · 销售回款 · 试用转正式 · 独立退款</span>
        </div>
      </header>
      <div className="adm-responsibility-note" role="note">
        <strong>存量事实导入</strong>
        <span>只写入已经发生的客户、回款、试用转正与退款事实，不会创建未来目标或经营预期；未来计划请在“目标与预期”维护。</span>
      </div>
      <CustomerWorkbookImportSection onDataChanged={onDataChanged} />
    </main>
  );
}
