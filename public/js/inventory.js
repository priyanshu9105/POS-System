(() => {
    const state = {
        products: [],
        lowStockItems: [],
        orders: [],
        search: '',
        stockFilter: 'all',
        categoryFilter: 'All',
        sortKey: 'name',
        sortDir: 'asc',
        editingProductId: null,
        restockProductId: null,
    };

    const el = {
        navLowStockBadge: document.getElementById('nav-low-stock-badge'),
        lowStockBanner: document.getElementById('low-stock-banner'),
        alertBannerTitle: document.getElementById('alert-banner-title'),
        alertItemsList: document.getElementById('alert-items-list'),
        filterLowStockBtn: document.getElementById('filter-low-stock-btn'),

        kpiTotalProducts: document.getElementById('kpi-total-products'),
        kpiTotalUnits: document.getElementById('kpi-total-units'),
        kpiLowStock: document.getElementById('kpi-low-stock'),
        kpiOutOfStock: document.getElementById('kpi-out-of-stock'),
        kpiTodayRevenue: document.getElementById('kpi-today-revenue'),
        kpiTodayTax: document.getElementById('kpi-today-tax'),
        kpiTodayOrders: document.getElementById('kpi-today-orders'),
        kpiTodayItems: document.getElementById('kpi-today-items'),

        inventorySearch: document.getElementById('inventory-search'),
        stockFilterSelect: document.getElementById('stock-filter-select'),
        categoryFilterSelect: document.getElementById('category-filter-select'),
        openAddProductBtn: document.getElementById('open-add-product-btn'),
        inventoryTbody: document.getElementById('inventory-tbody'),

        receiptSearchInput: document.getElementById('receipt-search-input'),
        refreshOrdersBtn: document.getElementById('refresh-orders-btn'),
        ordersTbody: document.getElementById('orders-tbody'),

        productModal: document.getElementById('product-modal'),
        productModalTitle: document.getElementById('product-modal-title'),
        productForm: document.getElementById('product-form'),
        prodSku: document.getElementById('prod-sku'),
        prodCategory: document.getElementById('prod-category'),
        prodName: document.getElementById('prod-name'),
        prodPrice: document.getElementById('prod-price'),
        prodStock: document.getElementById('prod-stock'),
        prodThreshold: document.getElementById('prod-threshold'),

        restockModal: document.getElementById('restock-modal'),
        restockForm: document.getElementById('restock-form'),
        restockProductSummary: document.getElementById('restock-product-summary'),
        restockDeltaInput: document.getElementById('restock-delta-input'),

        receiptModal: document.getElementById('receipt-modal'),
        thermalReceipt: document.getElementById('thermal-receipt'),
        printReceiptBtn: document.getElementById('print-receipt-btn'),
        toastContainer: document.getElementById('toast-container'),
    };

    function formatMoney(value) {
        return `$${(Number(value) || 0).toFixed(2)}`;
    }

    function escapeHtml(text) {
        return String(text ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function showToast(message, type = 'info') {
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = message;
        el.toastContainer.appendChild(toast);
        setTimeout(() => toast.remove(), 3600);
    }

    function getStatusInfo(product) {
        if (product.stock_quantity <= 0) {
            return { rank: 0, cls: 'out-stock', label: 'Out of Stock' };
        }
        if (product.stock_quantity <= product.low_stock_threshold) {
            return { rank: 1, cls: 'low-stock', label: 'Low Stock' };
        }
        return { rank: 2, cls: 'in-stock', label: 'In Stock' };
    }

    async function loadInventory() {
        try {
            const [allRes, lowRes] = await Promise.all([
                fetch('/api/products'),
                fetch('/api/products?low_stock=true'),
            ]);
            if (!allRes.ok || !lowRes.ok) {
                throw new Error('Failed to load inventory data.');
            }

            const allData = await allRes.json();
            const lowData = await lowRes.json();

            state.products = allData.products || [];
            state.lowStockItems = lowData.products || [];

            updateSummaryUI(allData.summary);
            populateCategoryDropdown(allData.categories || []);
            renderLowStockBanner();
            renderInventoryTable();
        } catch (err) {
            showToast(err.message || 'Error loading inventory.', 'error');
        }
    }

    async function loadOrders() {
        try {
            const receiptQ = el.receiptSearchInput.value.trim();
            const url = receiptQ
                ? `/api/orders?limit=25&receipt=${encodeURIComponent(receiptQ)}`
                : '/api/orders?limit=25';

            const response = await fetch(url);
            if (!response.ok) throw new Error('Failed to load sales history.');
            const data = await response.json();

            state.orders = data.orders || [];
            const today = data.summary?.today || {};
            el.kpiTodayRevenue.textContent = formatMoney(today.revenue || 0);
            el.kpiTodayTax.textContent = `${formatMoney(today.tax_collected || 0)} tax collected`;
            el.kpiTodayOrders.textContent = Number(today.orders_count || 0);
            el.kpiTodayItems.textContent = `${Number(today.items_sold || 0)} items sold today`;

            renderOrdersTable();
        } catch (err) {
            showToast(err.message || 'Error loading orders.', 'error');
        }
    }

    function updateSummaryUI(summary = {}) {
        const lowCount = Number(summary.low_stock_count || 0);
        const outCount = Number(summary.out_of_stock_count || 0);
        el.navLowStockBadge.textContent = lowCount;
        el.navLowStockBadge.classList.toggle('is-zero', lowCount === 0);

        el.kpiTotalProducts.textContent = Number(summary.total || 0);
        el.kpiTotalUnits.textContent = `${Number(summary.total_units || 0)} units in stock`;
        el.kpiLowStock.textContent = lowCount;
        el.kpiOutOfStock.textContent = `${outCount} out of stock`;
    }

    function populateCategoryDropdown(categories) {
        const prev = state.categoryFilter;
        const options = ['All', ...categories];
        el.categoryFilterSelect.innerHTML = options
            .map(
                (cat) =>
                    `<option value="${escapeHtml(cat)}">${
                        cat === 'All' ? 'All Categories' : escapeHtml(cat)
                    }</option>`
            )
            .join('');
        el.categoryFilterSelect.value = options.includes(prev) ? prev : 'All';
        state.categoryFilter = el.categoryFilterSelect.value;
    }

    function renderLowStockBanner() {
        if (state.lowStockItems.length === 0) {
            el.lowStockBanner.classList.add('is-hidden');
            return;
        }

        el.lowStockBanner.classList.remove('is-hidden');
        el.alertBannerTitle.textContent = `${state.lowStockItems.length} Product(s) Require Restocking`;

        el.alertItemsList.innerHTML = state.lowStockItems
            .map((item) => {
                const isOut = item.stock_quantity === 0;
                return `
                    <span class="alert-item-chip ${isOut ? 'is-out' : ''}">
                        <span>${escapeHtml(item.sku)}: ${escapeHtml(item.name)}</span>
                        <strong>(${item.stock_quantity} / min ${item.low_stock_threshold})</strong>
                        <button
                            type="button"
                            class="chip-btn"
                            data-quick-restock="${item.id}"
                            title="Quick +10 restock"
                        >+10</button>
                    </span>
                `;
            })
            .join('');
    }

    function getFilteredAndSortedProducts() {
        const q = state.search.trim().toLowerCase();
        const filtered = state.products.filter((p) => {
            if (state.stockFilter === 'low' && p.stock_quantity > p.low_stock_threshold) {
                return false;
            }
            if (state.stockFilter === 'out' && p.stock_quantity > 0) {
                return false;
            }
            if (state.categoryFilter !== 'All' && p.category !== state.categoryFilter) {
                return false;
            }
            if (q) {
                return (
                    p.name.toLowerCase().includes(q) ||
                    p.sku.toLowerCase().includes(q) ||
                    p.category.toLowerCase().includes(q)
                );
            }
            return true;
        });

        const dir = state.sortDir === 'asc' ? 1 : -1;
        return filtered.sort((a, b) => {
            if (state.sortKey === 'status') {
                return (getStatusInfo(a).rank - getStatusInfo(b).rank) * dir;
            }
            const valA = a[state.sortKey];
            const valB = b[state.sortKey];
            if (typeof valA === 'number' && typeof valB === 'number') {
                return (valA - valB) * dir;
            }
            return String(valA).localeCompare(String(valB)) * dir;
        });
    }

    function renderInventoryTable() {
        const rows = getFilteredAndSortedProducts();

        document.querySelectorAll('th.sortable').forEach((th) => {
            const key = th.dataset.sort;
            const base = th.textContent.replace(/ [\u25B2\u25BC]$/, '');
            if (key === state.sortKey) {
                th.textContent = `${base} ${state.sortDir === 'asc' ? '\u25B2' : '\u25BC'}`;
            } else {
                th.textContent = base;
            }
        });

        if (rows.length === 0) {
            el.inventoryTbody.innerHTML = `
                <tr>
                    <td colspan="8" style="text-align: center; padding: 28px; color: var(--text-muted);">
                        No inventory items match the current filters.
                    </td>
                </tr>
            `;
            return;
        }

        el.inventoryTbody.innerHTML = rows
            .map((product) => {
                const status = getStatusInfo(product);
                return `
                    <tr>
                        <td><span class="sku-tag">${escapeHtml(product.sku)}</span></td>
                        <td><strong>${escapeHtml(product.name)}</strong></td>
                        <td>${escapeHtml(product.category)}</td>
                        <td>${formatMoney(product.price)}</td>
                        <td><strong>${product.stock_quantity}</strong></td>
                        <td>${product.low_stock_threshold}</td>
                        <td><span class="stock-badge ${status.cls}">${status.label}</span></td>
                        <td>
                            <div class="row-actions">
                                <button type="button" class="btn btn-success btn-sm" data-restock-id="${product.id}">
                                    + Restock
                                </button>
                                <button type="button" class="btn btn-secondary btn-sm" data-edit-id="${product.id}">
                                    Edit
                                </button>
                                <button type="button" class="btn btn-danger-outline btn-sm" data-delete-id="${product.id}">
                                    Delete
                                </button>
                            </div>
                        </td>
                    </tr>
                `;
            })
            .join('');
    }

    function renderOrdersTable() {
        if (state.orders.length === 0) {
            el.ordersTbody.innerHTML = `
                <tr>
                    <td colspan="9" style="text-align: center; padding: 28px; color: var(--text-muted);">
                        No transactions recorded yet.
                    </td>
                </tr>
            `;
            return;
        }

        el.ordersTbody.innerHTML = state.orders
            .map((order) => {
                const dateStr = new Date(`${order.created_at.replace(' ', 'T')}Z`).toLocaleString();
                const totalUnits = (order.items || []).reduce((sum, i) => sum + i.quantity, 0);
                const itemNames = (order.items || [])
                    .map((i) => `${i.product_name} (x${i.quantity})`)
                    .join(', ');

                return `
                    <tr>
                        <td><strong>${escapeHtml(order.receipt_number)}</strong></td>
                        <td>${escapeHtml(dateStr)}</td>
                        <td title="${escapeHtml(itemNames)}">${totalUnits} item${
                    totalUnits === 1 ? '' : 's'
                }</td>
                        <td><span class="sku-tag">${escapeHtml(order.payment_method)}</span></td>
                        <td>${formatMoney(order.subtotal)}</td>
                        <td>-${formatMoney(order.discount_amount)}</td>
                        <td>${formatMoney(order.tax_amount)}</td>
                        <td><strong>${formatMoney(order.grand_total)}</strong></td>
                        <td>
                            <button type="button" class="btn btn-secondary btn-sm" data-view-order="${order.id}">
                                Receipt
                            </button>
                        </td>
                    </tr>
                `;
            })
            .join('');
    }

    function openProductModal(product = null) {
        state.editingProductId = product ? product.id : null;
        el.productModalTitle.textContent = product ? `Edit ${product.sku}` : 'Add New Product';
        el.prodSku.value = product ? product.sku : '';
        el.prodName.value = product ? product.name : '';
        el.prodCategory.value = product ? product.category : 'General';
        el.prodPrice.value = product ? Number(product.price).toFixed(2) : '';
        el.prodStock.value = product ? product.stock_quantity : 10;
        el.prodThreshold.value = product ? product.low_stock_threshold : 5;
        el.productModal.classList.add('is-open');
        el.prodSku.focus();
    }

    function openRestockModal(productId) {
        const product = state.products.find((p) => p.id === productId);
        if (!product) return;
        state.restockProductId = productId;
        el.restockProductSummary.textContent = `${product.sku} — ${product.name} (Current stock: ${product.stock_quantity})`;
        el.restockDeltaInput.value = '10';
        el.restockModal.classList.add('is-open');
        el.restockDeltaInput.focus();
        el.restockDeltaInput.select();
    }

    async function performRestock(productId, delta) {
        try {
            const response = await fetch(`/api/products/${productId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ restock_delta: delta }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Restock failed.');

            el.restockModal.classList.remove('is-open');
            showToast(
                `Restocked ${data.product.name} (+${delta} -> ${data.product.stock_quantity} in stock).`,
                'success'
            );
            await loadInventory();
        } catch (err) {
            showToast(err.message || 'Unable to restock product.', 'error');
        }
    }

    async function deleteProduct(productId) {
        const product = state.products.find((p) => p.id === productId);
        if (!product) return;

        try {
            const response = await fetch(`/api/products/${productId}`, {
                method: 'DELETE',
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Delete failed.');

            showToast(`Deleted "${product.name}".`, 'success');
            await loadInventory();
        } catch (err) {
            showToast(err.message || 'Cannot delete product.', 'error');
        }
    }

    function openReceiptPreview(order) {
        const dateStr = new Date(`${order.created_at.replace(' ', 'T')}Z`).toLocaleString();
        const itemRows = (order.items || [])
            .map(
                (item) => `
                <tr>
                    <td>
                        <div>${escapeHtml(item.product_name)}</div>
                        <div style="font-size:10px;">${escapeHtml(item.sku)} &times; ${
                    item.quantity
                } @ ${formatMoney(item.unit_price)}</div>
                    </td>
                    <td class="num">${formatMoney(item.line_total)}</td>
                </tr>
            `
            )
            .join('');

        el.thermalReceipt.innerHTML = `
            <div class="receipt-center">
                <div class="receipt-store-name">SWIFTPOS RETAIL</div>
                <div>420 Market Street, Suite 100</div>
                <div>Tel: (555) 234-5678</div>
            </div>
            <hr class="receipt-divider" />
            <div class="receipt-meta-row">
                <span>Receipt:</span>
                <strong>${escapeHtml(order.receipt_number)}</strong>
            </div>
            <div class="receipt-meta-row">
                <span>Date:</span>
                <span>${escapeHtml(dateStr)}</span>
            </div>
            <div class="receipt-meta-row">
                <span>Payment:</span>
                <span>${escapeHtml(order.payment_method)}</span>
            </div>
            <hr class="receipt-divider" />
            <table class="receipt-items-table">
                <thead>
                    <tr>
                        <th>Item</th>
                        <th class="num">Total</th>
                    </tr>
                </thead>
                <tbody>${itemRows}</tbody>
            </table>
            <hr class="receipt-divider" />
            <div class="receipt-total-row">
                <span>Subtotal</span>
                <span>${formatMoney(order.subtotal)}</span>
            </div>
            <div class="receipt-total-row">
                <span>Discount</span>
                <span>-${formatMoney(order.discount_amount)}</span>
            </div>
            <div class="receipt-total-row">
                <span>Tax</span>
                <span>${formatMoney(order.tax_amount)}</span>
            </div>
            <div class="receipt-total-row receipt-grand">
                <span>GRAND TOTAL</span>
                <span>${formatMoney(order.grand_total)}</span>
            </div>
            <hr class="receipt-divider" />
            <div class="receipt-total-row">
                <span>Tendered (${escapeHtml(order.payment_method)})</span>
                <span>${formatMoney(order.amount_tendered)}</span>
            </div>
            <div class="receipt-total-row">
                <span>Change Due</span>
                <span>${formatMoney(order.change_due)}</span>
            </div>
            <div class="receipt-barcode" aria-hidden="true"></div>
            <div class="receipt-center" style="margin-top:6px;">
                <div>${escapeHtml(order.receipt_number)}</div>
                <div>Thank you for shopping with us!</div>
            </div>
        `;
        el.receiptModal.classList.add('is-open');
    }

    // ----------------------------------------------------------------------
    // Event Listeners
    // ----------------------------------------------------------------------
    el.inventorySearch.addEventListener('input', (e) => {
        state.search = e.target.value;
        renderInventoryTable();
    });

    el.stockFilterSelect.addEventListener('change', (e) => {
        state.stockFilter = e.target.value;
        renderInventoryTable();
    });

    el.categoryFilterSelect.addEventListener('change', (e) => {
        state.categoryFilter = e.target.value;
        renderInventoryTable();
    });

    el.filterLowStockBtn.addEventListener('click', () => {
        const nextFilter = state.stockFilter === 'low' ? 'all' : 'low';
        state.stockFilter = nextFilter;
        el.stockFilterSelect.value = nextFilter;
        el.filterLowStockBtn.textContent =
            nextFilter === 'low' ? 'Show All Products' : 'Show Low Stock Only';
        renderInventoryTable();
    });

    document.querySelectorAll('th.sortable').forEach((th) => {
        th.addEventListener('click', () => {
            const key = th.dataset.sort;
            if (state.sortKey === key) {
                state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
            } else {
                state.sortKey = key;
                state.sortDir = 'asc';
            }
            renderInventoryTable();
        });
    });

    el.alertItemsList.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-quick-restock]');
        if (!btn) return;
        const id = Number(btn.dataset.quickRestock);
        performRestock(id, 10);
    });

    el.inventoryTbody.addEventListener('click', (e) => {
        const restockBtn = e.target.closest('[data-restock-id]');
        if (restockBtn) {
            openRestockModal(Number(restockBtn.dataset.restockId));
            return;
        }
        const editBtn = e.target.closest('[data-edit-id]');
        if (editBtn) {
            const prod = state.products.find((p) => p.id === Number(editBtn.dataset.editId));
            if (prod) openProductModal(prod);
            return;
        }
        const delBtn = e.target.closest('[data-delete-id]');
        if (delBtn) {
            deleteProduct(Number(delBtn.dataset.deleteId));
        }
    });

    el.ordersTbody.addEventListener('click', (e) => {
        const viewBtn = e.target.closest('[data-view-order]');
        if (!viewBtn) return;
        const order = state.orders.find((o) => o.id === Number(viewBtn.dataset.viewOrder));
        if (order) openReceiptPreview(order);
    });

    el.openAddProductBtn.addEventListener('click', () => openProductModal(null));

    el.productForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
            sku: el.prodSku.value.trim().toUpperCase(),
            name: el.prodName.value.trim(),
            category: el.prodCategory.value.trim() || 'General',
            price: Number(el.prodPrice.value),
            stock_quantity: Number(el.prodStock.value),
            low_stock_threshold: Number(el.prodThreshold.value),
        };

        const isEdit = state.editingProductId !== null;
        const url = isEdit ? `/api/products/${state.editingProductId}` : '/api/products';
        const method = isEdit ? 'PUT' : 'POST';

        try {
            const response = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Failed to save product.');

            el.productModal.classList.remove('is-open');
            showToast(
                isEdit
                    ? `Updated ${data.product.name}.`
                    : `Added ${data.product.name} (${data.product.sku}).`,
                'success'
            );
            await loadInventory();
        } catch (err) {
            showToast(err.message || 'Error saving product.', 'error');
        }
    });

    el.restockModal.addEventListener('click', (e) => {
        const preset = e.target.closest('[data-restock-preset]');
        if (preset) {
            el.restockDeltaInput.value = preset.dataset.restockPreset;
        }
    });

    el.restockForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const delta = parseInt(el.restockDeltaInput.value, 10);
        if (!Number.isInteger(delta) || delta <= 0) {
            showToast('Please enter a positive integer quantity.', 'warning');
            return;
        }
        performRestock(state.restockProductId, delta);
    });

    el.receiptSearchInput.addEventListener('input', () => loadOrders());
    el.refreshOrdersBtn.addEventListener('click', () => {
        loadInventory();
        loadOrders();
    });

    el.printReceiptBtn.addEventListener('click', () => window.print());

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
        btn.addEventListener('click', () => {
            document.getElementById(btn.dataset.closeModal)?.classList.remove('is-open');
        });
    });

    [el.productModal, el.restockModal, el.receiptModal].forEach((modal) => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) modal.classList.remove('is-open');
        });
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            el.productModal.classList.remove('is-open');
            el.restockModal.classList.remove('is-open');
            el.receiptModal.classList.remove('is-open');
        }
    });

    // Initial load
    loadInventory();
    loadOrders();
})();
