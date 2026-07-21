import CustomerWorkbookImportSection from './CustomerWorkbookImportSection';
import './AdminSystem.css';

export default function CustomerWorkbookMaintenancePage({ onDataChanged }) {
  return (
    <main className="adm-page" aria-labelledby="customer-workbook-maintenance-title">
      <header className="adm-toolbar">
        <div>
          <h2 id="customer-workbook-maintenance-title">客户数据导入</h2>
          <span>按客户名称匹配 · 销售回款 · 试用转正 · 独立退款</span>
        </div>
      </header>
      <div className="adm-responsibility-note" role="note">
        <strong>客户事实工作簿</strong>
        <span>这里按客户名称维护已经发生的客户、回款、试用转正与退款；试用主记录、行为和人员归属请使用“试用数据导入”（同样按客户名称导入）。本页不会创建未来目标或经营预期，未来计划请在“目标与预期”维护。</span>
      </div>
      <CustomerWorkbookImportSection onDataChanged={onDataChanged} />
    </main>
  );
}
