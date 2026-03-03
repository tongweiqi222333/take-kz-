/**
 * Get all employees with pagination
 * GET /api/employees
 * @query {number} page - Page number (default: 1)
 * @query {number} limit - Items per page (default: 10)
 * @query {string} fields - Comma-separated fields to return
 */
 const getAllEmployees = handleRequest(async (req, res) => {
  const { page = DEFAULT_PAGE, limit = DEFAULT_LIMIT, fields } = req.query;
  const { pageNum, limitNum } = validatePaginationParams(page, limit);
  
  const skip = (pageNum - 1) * limitNum;
  const projection = buildProjection(fields);
  
  // Execute queries in parallel for better performance
  const [employeesList, total] = await Promise.all([
    employees.find({}, {
      limit: limitNum,
      skip: skip,
      sort: { _id: 1 },
      projection
    }),
    employees.count({})
  ]);

  res.json({
    success: true,
    pagination: createPaginationResponse(total, pageNum, limitNum),
    data: employeesList
  });
});

/**
 * Get employee by username (case-insensitive)
 * GET /api/employees/username/:username
 */
const getEmployeeByUsername = handleRequest(async (req, res) => {
  const { username } = req.params;
  
  if (!username?.trim()) {
    throw new EmployeeError('Username is required', 400);
  }

  // Use case-insensitive regex search with index hint for performance
  const employee = await employees.findOne({
    name: { $regex: new RegExp(`^${username}$`, 'i') }
  }).hint({ name: 1 }); // Assumes an index on the 'name' field

  if (!employee) {
    throw new EmployeeError(`User with username '${username}' not found`, 404);
  }

  res.json({
    success: true,
    data: employee
  });
});

/**
 * Get employee by ID
 * GET /api/employees/id/:id
 */
const getEmployeeById = handleRequest(async (req, res) => {
  const { id } = req.params;
  validateObjectId(id);

  const employee = await employees.findOne({ _id: id });

  if (!employee) {
    throw new EmployeeError(`User with ID '${id}' not found`, 404);
  }

  res.json({
    success: true,
    data: employee
  });
});

/**
 * Get all unique jobs with statistics
 * GET /api/employees/jobs
 * @query {number} employeeLimit - Max employees to return per job (default: 10)
 */
const getAllJobs = handleRequest(async (req, res) => {
  const { employeeLimit = 10 } = req.query;
  const employeeLimitNum = parseInt(employeeLimit) || 10;

  // Define the job filter for reuse
  const jobFilter = { 
    job: { 
      $exists: true, 
      $ne: null, 
      $ne: '' 
    } 
  };

  // Execute both queries in parallel
  const [validJobs, jobStats] = await Promise.all([
    employees.distinct('job', jobFilter),
    employees.aggregate([
      { $match: jobFilter },
      { $group: {
          _id: '$job',
          count: { $sum: 1 },
          employees: { 
            $push: { 
              name: '$name', 
              _id: '$_id',
              email: '$email' // Include email if available
            } 
          }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 100 } // Limit total job types to prevent huge responses
    ])
  ]);

  // Limit employee list per job and add metadata
  const limitedJobStats = jobStats.map(stat => ({
    job: stat._id,
    totalEmployees: stat.count,
    employees: stat.employees.slice(0, employeeLimitNum),
    hasMore: stat.employees.length > employeeLimitNum
  }));

  res.json({
    success: true,
    summary: {
      totalJobs: validJobs.length,
      jobsWithEmployees: jobStats.length
    },
    data: limitedJobStats
  });
});

/**
 * Get employees within a specific ID range
 * GET /api/employees/range
 * @query {string} start - Start ID (required)
 * @query {string} end - End ID (required)
 * @query {string} fields - Comma-separated fields to return
 */
const getEmployeesInIdRange = handleRequest(async (req, res) => {
  const { start, end, fields } = req.query;

  if (!start || !end) {
    throw new EmployeeError('Please provide both start and end ID parameters', 400);
  }

  validateObjectId(start, 'start ID');
  validateObjectId(end, 'end ID');

  // Validate logical range
  if (start > end) {
    throw new EmployeeError('Start ID must be less than or equal to end ID', 400);
  }

  const projection = buildProjection(fields);

  const employeesInRange = await employees.find(
    {
      _id: { 
        $gte: start, 
        $lte: end 
      }
    },
    projection
  );

  res.json({
    success: true,
    range: { start, end },
    count: employeesInRange.length,
    data: employeesInRange
  });
});

/**
 * Get paginated employees within ID range
 * GET /api/employees/range/paginated
 * @query {string} start - Start ID (required)
 * @query {string} end - End ID (required)
 * @query {number} page - Page number (default: 1)
 * @query {number} limit - Items per page (default: 10)
 * @query {string} sort - Sort order: 'asc' or 'desc' (default: 'asc')
 * @query {string} fields - Comma-separated fields to return
 */
const getEmployeesInIdRangePaginated = handleRequest(async (req, res) => {
  const { 
    start, 
    end, 
    page = DEFAULT_PAGE, 
    limit = DEFAULT_LIMIT,
    sort = 'asc',
    fields 
  } = req.query;

  if (!start || !end) {
    throw new EmployeeError('Please provide both start and end ID parameters', 400);
  }

  validateObjectId(start, 'start ID');
  validateObjectId(end, 'end ID');
  
  if (start > end) {
    throw new EmployeeError('Start ID must be less than or equal to end ID', 400);
  }

  const { pageNum, limitNum } = validatePaginationParams(page, limit);
  const skip = (pageNum - 1) * limitNum;
  const projection = buildProjection(fields);

  // Build query
  const query = {
    _id: { $gte: start, $lte: end }
  };

  // Execute count and find in parallel
  const [total, employeesInRange] = await Promise.all([
    employees.count(query),
    employees.find(query, {
      limit: limitNum,
      skip: skip,
      sort: { _id: sort.toLowerCase() === 'asc' ? 1 : -1 },
      projection
    })
  ]);

  res.json({
    success: true,
    pagination: createPaginationResponse(total, pageNum, limitNum),
    range: { start, end },
    data: employeesInRange
  });
});

module.exports = {
  getAllEmployees,
  getEmployeeByUsername,
  getEmployeeById,
  getAllJobs,
  getEmployeesInIdRange,
  getEmployeesInIdRangePaginated
};