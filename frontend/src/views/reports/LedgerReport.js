/* eslint-disable react-hooks/exhaustive-deps */
import { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import {
  CContainer,
  CRow,
  CCol,
  CCard,
  CCardBody,
  CSpinner,
  CTable,
  CTableHead,
  CTableRow,
  CTableHeaderCell,
  CTableBody,
  CTableDataCell,
  CBadge,
} from '@coreui/react'
import CIcon from '@coreui/icons-react'
import {
  cilCalendar,
  cilMoney,
  cilCloudDownload,
  cilCheckCircle,
  cilXCircle,
  cilBriefcase,
  cilInstitution,
  cilSwapHorizontal,
  cilWallet,
} from '@coreui/icons'
import { getDashboardData } from '../../actions/dashboardAction'
import { formatDateInput } from '../../helpers/Date'
import { showToast } from '../../utils/toast'
import axiosInstance from '../../utils/config'

// Values use the `datetime-local` format (YYYY-MM-DDTHH:mm). The backend reads them as IST.
const DAY_START_TIME = '00:00'
const DAY_END_TIME = '23:59'
const toStartOfDay = (date) => `${formatDateInput(date)}T${DAY_START_TIME}`
const toEndOfDay = (date) => `${formatDateInput(date)}T${DAY_END_TIME}`

const formatDateTimeLabel = (value) => {
  if (!value) return ''
  const [datePart, timePart = DAY_START_TIME] = value.split('T')
  const [year, month, day] = datePart.split('-').map(Number)
  const [hours, minutes] = timePart.split(':').map(Number)
  const date = new Date(year, month - 1, day, hours, minutes)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
}

const toFileSafe = (value) => value.replace('T', '_').replace(/:/g, '-')

const LedgerReport = () => {
  const dispatch = useDispatch()
  const { loading, data, error } = useSelector((state) => state.dashboard)

  const today = new Date()

  const [activePreset, setActivePreset] = useState('today')
  const [startDateTime, setStartDateTime] = useState(toStartOfDay(today))
  const [endDateTime, setEndDateTime] = useState(toEndOfDay(today))
  // The range the report on screen was fetched for (inputs may be edited before Apply).
  const [appliedRange, setAppliedRange] = useState({
    start: toStartOfDay(today),
    end: toEndOfDay(today),
  })
  const [downloadingExcel, setDownloadingExcel] = useState(false)

  const isValidRange = (start, end) => Boolean(start && end) && start <= end

  const fetchReport = (start, end) => {
    setAppliedRange({ start, end })
    dispatch(getDashboardData({ startDate: start, endDate: end }))
  }

  const applyPreset = (preset, start, end) => {
    setActivePreset(preset)
    setStartDateTime(start)
    setEndDateTime(end)
    fetchReport(start, end)
  }

  const handleApply = () => {
    if (!startDateTime || !endDateTime) {
      showToast('Please select both start and end date & time', 'error')
      return
    }
    if (!isValidRange(startDateTime, endDateTime)) {
      showToast('Start date & time must be before end date & time', 'error')
      return
    }
    setActivePreset('custom')
    fetchReport(startDateTime, endDateTime)
  }

  const handleStartDateTimeChange = (val) => {
    setStartDateTime(val)
    setActivePreset('custom')
  }

  const handleEndDateTimeChange = (val) => {
    setEndDateTime(val)
    setActivePreset('custom')
  }

  const setToday = () => {
    const now = new Date()
    applyPreset('today', toStartOfDay(now), toEndOfDay(now))
  }

  const setYesterday = () => {
    const d = new Date()
    d.setDate(d.getDate() - 1)
    applyPreset('yesterday', toStartOfDay(d), toEndOfDay(d))
  }

  const setLast7Days = () => {
    const d = new Date()
    d.setDate(d.getDate() - 6)
    applyPreset('last7days', toStartOfDay(d), toEndOfDay(new Date()))
  }

  const setThisMonth = () => {
    const now = new Date()
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1)
    applyPreset('thisMonth', toStartOfDay(firstDay), toEndOfDay(now))
  }

  const handleDownloadExcel = async () => {
    // Export the range currently shown on screen, not unapplied edits in the inputs.
    const { start, end } = appliedRange
    try {
      setDownloadingExcel(true)
      const params = new URLSearchParams({ startDate: start, endDate: end }).toString()
      const response = await axiosInstance.get(`api/v1/admin/reports/export-excel?${params}`, {
        responseType: 'blob',
      })

      const url = window.URL.createObjectURL(new Blob([response.data]))
      const link = document.createElement('a')
      link.href = url
      link.setAttribute(
        'download',
        `Financial_Report_${toFileSafe(start)}_to_${toFileSafe(end)}.xlsx`,
      )
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Error downloading excel:', err)
      alert('Failed to download Excel report')
    } finally {
      setDownloadingExcel(false)
    }
  }

  useEffect(() => {
    fetchReport(startDateTime, endDateTime)
  }, [])

  const counts = data?.counts || {}

  const formatRs = (val) => {
    return '₹' + Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })
  }

  const totalAmount = counts.totalAmount || 0
  const totalCommission = counts.totalCommission || 0
  const govtTaxAmount = counts.govtTaxAmount ?? Math.max(0, totalAmount - totalCommission)
  const totalRefundedAmount = counts.totalRefundedAmount || 0
  const totalWithdrawalsProcessed = counts.totalWithdrawalsProcessed || 0
  const totalWalletAmountUsed = counts.totalWalletAmountUsed || 0

  // Total = Commission + Amount Refunded - Withdrawal Amount - Amount Used from Wallet
  const dayEndBalance =
    counts.expectedDayEndBalance ??
    (totalCommission + totalRefundedAmount - totalWithdrawalsProcessed - totalWalletAmountUsed)

  const categoryLabels = {
    border_tax: 'Border Tax',
    road_tax: 'Road Tax',
    all_india_tax: 'All India Tax',
    all_india_permit: 'All India Permit',
  }

  const dateDisplayStr = `${formatDateTimeLabel(appliedRange.start)} to ${formatDateTimeLabel(appliedRange.end)}`

  return (
    <CContainer fluid className="py-3">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .card { border: 1px solid #ddd !important; box-shadow: none !important; }
        }
        .hero-balance-card {
          background: linear-gradient(135deg, #10b981 0%, #059669 100%);
          color: white;
          border-radius: 12px;
        }
        .step-box {
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          border-radius: 10px;
          padding: 1.25rem;
        }
        .step-number {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-weight: 700;
          font-size: 0.9rem;
        }
        .date-filter-card {
          background: #ffffff;
          border-radius: 12px;
          border: 1px solid #e2e8f0 !important;
        }
        .date-filter-card-body {
          padding-top: 0.75rem !important;
          padding-bottom: 0.75rem !important;
        }
        .date-filter-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 0.75rem;
          margin: 0;
          width: 100%;
        }
        .date-filter-left {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          margin: 0;
        }
        .date-filter-label {
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          font-weight: 600;
          font-size: 0.95rem;
          color: #1e293b;
          margin: 0;
          line-height: 1;
        }
        .preset-btn-group {
          background-color: #f1f5f9;
          padding: 3px;
          border-radius: 30px;
          display: inline-flex;
          align-items: center;
          margin: 0;
        }
        .preset-btn {
          border: none;
          border-radius: 20px;
          padding: 6px 16px;
          font-size: 0.85rem;
          font-weight: 600;
          color: #64748b;
          background: transparent;
          transition: all 0.2s ease;
          cursor: pointer;
          line-height: 1;
          display: inline-flex;
          align-items: center;
          height: 30px;
          margin: 0;
        }
        .preset-btn.active {
          background-color: #10b981;
          color: #ffffff;
          box-shadow: 0 2px 4px rgba(16, 185, 129, 0.3);
        }
        .date-picker-wrapper {
          display: flex;
          align-items: center;
          gap: 0.35rem;
          margin: 0;
        }
        .date-picker-wrapper input[type="datetime-local"] {
          height: 36px;
          border-radius: 8px;
          border: 1px solid #cbd5e1;
          padding: 0 0.75rem;
          font-size: 0.9rem;
          font-weight: 500;
          color: #1e293b;
          outline: none;
          background-color: #f8fafc;
          transition: all 0.2s ease-in-out;
          margin: 0 !important;
          vertical-align: middle;
          display: inline-flex;
          align-items: center;
        }
        .date-picker-wrapper input[type="datetime-local"]:focus {
          border-color: #10b981;
          background-color: #ffffff;
          box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.15);
        }
      `}</style>

      {/* Header */}
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-3 no-print">
        <div>
          <h3 className="fw-bold mb-1">
            <CIcon icon={cilMoney} className="me-2 text-success" />
            Daily Financial Report
          </h3>
          <p className="text-muted small mb-0">
            Simple accounting overview from <span className="fw-semibold text-dark">{dateDisplayStr}</span> (start & end time included, IST).
          </p>
        </div>
        <div className="d-flex align-items-center gap-2 mt-2 mt-md-0">
          <button
            className="btn btn-info text-white btn-sm d-inline-flex align-items-center gap-1 fw-semibold"
            disabled={downloadingExcel}
            onClick={handleDownloadExcel}
          >
            {downloadingExcel ? (
              <CSpinner size="sm" color="light" />
            ) : (
              <CIcon icon={cilCloudDownload} className="me-1" />
            )}
            Download Payment Report
          </button>
        </div>
      </div>

      {/* Sleek Vertically Centered Multi-Date Selector Bar */}
      <CCard className="mb-4 shadow-sm border-0 no-print date-filter-card">
        <CCardBody className="date-filter-card-body px-3">
          <div className="date-filter-bar">
            {/* Left Controls: Icon + Label + Segmented Presets */}
            <div className="date-filter-left">
              <div className="date-filter-label">
                <CIcon icon={cilCalendar} size="lg" className="text-success" />
                <span>Date Range:</span>
              </div>
              <div className="preset-btn-group">
                <button
                  type="button"
                  className={`preset-btn ${activePreset === 'today' ? 'active' : ''
                    }`}
                  onClick={setToday}
                >
                  Today
                </button>
                <button
                  type="button"
                  className={`preset-btn ${activePreset === 'yesterday' ? 'active' : ''
                    }`}
                  onClick={setYesterday}
                >
                  Yesterday
                </button>
                <button
                  type="button"
                  className={`preset-btn ${activePreset === 'last7days' ? 'active' : ''
                    }`}
                  onClick={setLast7Days}
                >
                  Last 7 Days
                </button>
                <button
                  type="button"
                  className={`preset-btn ${activePreset === 'thisMonth' ? 'active' : ''
                    }`}
                  onClick={setThisMonth}
                >
                  This Month
                </button>
              </div>
            </div>

            {/* Right Controls: Start + End Date-Time Pickers + Apply Button */}
            <div className="d-flex align-items-center gap-2 flex-wrap">
              <div className="date-picker-wrapper">
                <label htmlFor="reportStartDateTime" className="small text-muted fw-semibold me-1 mb-0">
                  Start:
                </label>
                <input
                  id="reportStartDateTime"
                  type="datetime-local"
                  value={startDateTime}
                  max={endDateTime || undefined}
                  onChange={(e) => handleStartDateTimeChange(e.target.value)}
                />
              </div>
              <div className="date-picker-wrapper">
                <label htmlFor="reportEndDateTime" className="small text-muted fw-semibold me-1 mb-0">
                  End:
                </label>
                <input
                  id="reportEndDateTime"
                  type="datetime-local"
                  value={endDateTime}
                  min={startDateTime || undefined}
                  onChange={(e) => handleEndDateTimeChange(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="btn btn-sm btn-success text-white fw-semibold rounded-2 px-3 d-inline-flex align-items-center justify-content-center"
                style={{ height: '36px' }}
                onClick={handleApply}
                disabled={!isValidRange(startDateTime, endDateTime)}
              >
                Apply
              </button>
            </div>
          </div>
        </CCardBody>
      </CCard>

      {loading ? (
        <div className="d-flex justify-content-center py-5">
          <CSpinner color="success" size="lg" />
        </div>
      ) : error ? (
        <div className="alert alert-danger">{error}</div>
      ) : (
        <>
          {/* Main Hero Card: Net Day End Balance */}
          <CCard className="mb-4 shadow-sm border-0 hero-balance-card">
            <CCardBody className="p-4 text-center">
              <div className="text-white-50 text-uppercase fw-bold tracking-wider small">
                Total Net Day End Balance
              </div>
              <div className="display-4 fw-bold my-2">{formatRs(dayEndBalance)}</div>
              <div className="small text-white-50">
                Formula: Commission ({formatRs(totalCommission)}) + Refunded to Wallet ({formatRs(totalRefundedAmount)}) - Withdrawals ({formatRs(totalWithdrawalsProcessed)}) - Used from Wallet ({formatRs(totalWalletAmountUsed)}) = {formatRs(dayEndBalance)}
              </div>
            </CCardBody>
          </CCard>

          {/* Simple Formula Step Cards */}
          <h5 className="fw-bold text-secondary mb-3">
            <CIcon icon={cilCalendar} className="me-2 text-primary" />
            Financial Breakdown for {dateDisplayStr}
          </h5>

          <CRow className="g-3 mb-4">
            {/* 1. Commission */}
            <CCol xs={12} sm={6} md={3}>
              <div className="step-box h-100 shadow-sm border-success">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <span className="badge bg-success">+ Add</span>
                  <CIcon icon={cilBriefcase} size="xl" className="text-success" />
                </div>
                <div className="text-muted small text-uppercase fw-semibold">
                  1. Commission
                </div>
                <div className="fs-3 fw-bold text-success mt-1">
                  + {formatRs(totalCommission)}
                </div>
                <div className="small text-muted mt-1">
                  Our total commission earned.
                </div>
              </div>
            </CCol>

            {/* 2. Amount Refunded to Wallet */}
            <CCol xs={12} sm={6} md={3}>
              <div className="step-box h-100 shadow-sm border-info">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <span className="badge bg-info text-white">+ Add</span>
                  <CIcon icon={cilXCircle} size="xl" className="text-info" />
                </div>
                <div className="text-muted small text-uppercase fw-semibold">
                  2. Refunded to Wallet
                </div>
                <div className="fs-3 fw-bold text-info mt-1">
                  + {formatRs(totalRefundedAmount)}
                </div>
                <div className="small text-muted mt-1">
                  Amount credited back to user wallets.
                </div>
              </div>
            </CCol>

            {/* 3. Withdrawal Amount */}
            <CCol xs={12} sm={6} md={3}>
              <div className="step-box h-100 shadow-sm border-danger">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <span className="badge bg-danger">- Deduct</span>
                  <CIcon icon={cilSwapHorizontal} size="xl" className="text-danger" />
                </div>
                <div className="text-muted small text-uppercase fw-semibold">
                  3. Withdrawal Amount
                </div>
                <div className="fs-3 fw-bold text-danger mt-1">
                  - {formatRs(totalWithdrawalsProcessed)}
                </div>
                <div className="small text-muted mt-1">
                  Withdrawals paid out to users.
                </div>
              </div>
            </CCol>

            {/* 4. Amount Used from Wallet */}
            <CCol xs={12} sm={6} md={3}>
              <div className="step-box h-100 shadow-sm border-warning">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <span className="badge bg-warning text-dark">- Deduct</span>
                  <CIcon icon={cilWallet} size="xl" className="text-warning" />
                </div>
                <div className="text-muted small text-uppercase fw-semibold">
                  4. Used from Wallet
                </div>
                <div className="fs-3 fw-bold text-warning mt-1">
                  - {formatRs(totalWalletAmountUsed)}
                </div>
                <div className="small text-muted mt-1">
                  Wallet balance redeemed for orders.
                </div>
              </div>
            </CCol>
          </CRow>

          {/* Reference Info: Total Collection & Govt Tax */}
          <CRow className="g-3 mb-4">
            <CCol xs={12} md={6}>
              <div className="step-box shadow-sm">
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <span className="fw-bold text-secondary">
                    <CIcon icon={cilMoney} className="me-1 text-primary" /> Total Amount Collected:
                  </span>
                  <span className="fs-5 fw-bold text-dark">{formatRs(totalAmount)}</span>
                </div>
                <div className="small text-muted">
                  Gross payments received from users for all orders.
                </div>
              </div>
            </CCol>
            <CCol xs={12} md={6}>
              <div className="step-box shadow-sm">
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <span className="fw-bold text-secondary">
                    <CIcon icon={cilInstitution} className="me-1 text-warning" /> Govt Tax Portion:
                  </span>
                  <span className="fs-5 fw-bold text-dark">{formatRs(govtTaxAmount)}</span>
                </div>
                <div className="small text-muted">
                  Tax portion paid to the government (Total Collected - Commission).
                </div>
              </div>
            </CCol>
          </CRow>

          {/* Simple Order Summary */}
          <h5 className="fw-bold text-secondary mb-3">Order Summary</h5>
          <CRow className="g-3 mb-4">
            <CCol xs={4}>
              <CCard className="border-0 shadow-sm text-center py-3">
                <div className="fs-3 fw-bold text-primary">{counts.totalOrders || 0}</div>
                <div className="text-muted small">Total Orders</div>
              </CCard>
            </CCol>
            <CCol xs={4}>
              <CCard className="border-0 shadow-sm text-center py-3">
                <div className="fs-3 fw-bold text-success">
                  <CIcon icon={cilCheckCircle} className="me-1" />
                  {counts.completedOrders || 0}
                </div>
                <div className="text-muted small">Completed Orders</div>
              </CCard>
            </CCol>
            <CCol xs={4}>
              <CCard className="border-0 shadow-sm text-center py-3">
                <div className="fs-3 fw-bold text-danger">
                  <CIcon icon={cilXCircle} className="me-1" />
                  {counts.cancelledOrders || 0}
                </div>
                <div className="text-muted small">Cancelled Orders</div>
              </CCard>
            </CCol>
          </CRow>

          {/* Simple Clean Table: Category Breakdown */}
          <CCard className="border-0 shadow-sm">
            <CCardBody className="p-0">
              <CTable align="middle" responsive hover className="mb-0">
                <CTableHead className="table-light">
                  <CTableRow>
                    <CTableHeaderCell>Tax Category</CTableHeaderCell>
                    <CTableHeaderCell className="text-center">Orders Count</CTableHeaderCell>
                    <CTableHeaderCell className="text-end">Total Collection</CTableHeaderCell>
                  </CTableRow>
                </CTableHead>
                <CTableBody>
                  {['border_tax', 'road_tax', 'all_india_tax', 'all_india_permit'].map((catKey) => {
                    const stat = counts.categoryStats?.[catKey] || {}
                    const count = stat.count || (counts[catKey.replace(/_([a-z])/g, (_, c) => c.toUpperCase())] || 0)
                    const amount = stat.amount || 0

                    return (
                      <CTableRow key={catKey}>
                        <CTableDataCell className="fw-semibold">
                          {categoryLabels[catKey] || catKey}
                        </CTableDataCell>
                        <CTableDataCell className="text-center">
                          <CBadge color="primary">{count}</CBadge>
                        </CTableDataCell>
                        <CTableDataCell className="text-end fw-bold">
                          {formatRs(amount)}
                        </CTableDataCell>
                      </CTableRow>
                    )
                  })}
                </CTableBody>
              </CTable>
            </CCardBody>
          </CCard>
        </>
      )}
    </CContainer>
  )
}

export default LedgerReport
