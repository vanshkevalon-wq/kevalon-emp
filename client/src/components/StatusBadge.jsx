const StatusBadge = ({ status }) => {
  const styles = {
    approved: 'bg-green-100 text-green-800',
    present: 'bg-green-100 text-green-800',
    pending: 'bg-yellow-100 text-yellow-800',
    rejected: 'bg-red-100 text-red-800',
    absent: 'bg-red-100 text-red-800',
    'half-day': 'bg-orange-100 text-orange-800',
    leave: 'bg-blue-100 text-blue-800',
  };

  const labels = {
    approved: 'Approved',
    present: 'Present',
    pending: 'Pending',
    rejected: 'Rejected',
    absent: 'Absent',
    'half-day': 'Half Day',
    leave: 'On Leave',
  };

  const cls = styles[status] || 'bg-gray-100 text-gray-800';

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${cls}`}>
      {labels[status] || status}
    </span>
  );
};

export default StatusBadge;
