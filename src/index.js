/**
 * Cloudflare Worker - IPv6 DDNS Updater (Multi-Site)
 * Queries IPv6 from multiple MikroTik Cloud DDNS and updates Cloudflare DNS records
 */

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(updateAllSites(env));
  },

  async fetch(request, env) {
    // Allow manual trigger via HTTP request
    const result = await updateAllSites(env);
    return new Response(JSON.stringify(result, null, 2), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
};

async function updateAllSites(env) {
  const startTime = Date.now();
  const results = [];

  try {
    // Parse sites configuration
    const { CF_API_TOKEN, CF_ZONE_ID, SITES } = env;
    
    if (!CF_API_TOKEN || !CF_ZONE_ID || !SITES) {
      return { 
        success: false, 
        error: 'Missing required environment variables (CF_API_TOKEN, CF_ZONE_ID, or SITES)',
        results 
      };
    }

    let sites;
    try {
      sites = JSON.parse(SITES);
    } catch (e) {
      return { 
        success: false, 
        error: 'Invalid SITES JSON format',
        results 
      };
    }

    if (!Array.isArray(sites) || sites.length === 0) {
      return { 
        success: false, 
        error: 'SITES must be a non-empty array',
        results 
      };
    }

    // Update each site
    for (const site of sites) {
      if (!site.mikrotik || !site.cloudflare) {
        results.push({
          success: false,
          error: 'Site missing mikrotik or cloudflare field',
          site
        });
        continue;
      }

      const result = await updateSite(
        site.mikrotik,
        site.cloudflare,
        CF_ZONE_ID,
        CF_API_TOKEN
      );
      
      results.push({
        mikrotik: site.mikrotik,
        cloudflare: site.cloudflare,
        ...result
      });
    }

    const allSuccess = results.every(r => r.success);
    const duration = Date.now() - startTime;

    return {
      success: allSuccess,
      totalSites: sites.length,
      successCount: results.filter(r => r.success).length,
      duration,
      results
    };

  } catch (error) {
    return { 
      success: false, 
      error: error.message,
      results 
    };
  }
}

async function updateSite(mikrotikDdns, cfRecordName, cfZoneId, cfApiToken) {
  const log = [];
  
  function addLog(level, message) {
    const timestamp = new Date().toISOString();
    log.push({ timestamp, level, message });
    console.log(`[${mikrotikDdns}] [${timestamp}] ${level}: ${message}`);
  }

  try {
    // Step 1: Query IPv6 from MikroTik DDNS
    addLog('INFO', `Querying IPv6 address from ${mikrotikDdns}...`);
    const ipv6Address = await queryIPv6(mikrotikDdns);
    
    if (!ipv6Address) {
      addLog('ERROR', 'Failed to resolve IPv6 address');
      return { success: false, error: 'DNS resolution failed', log };
    }

    addLog('INFO', `Resolved IPv6 address: ${ipv6Address}`);

    // Step 2: Get current Cloudflare DNS record
    addLog('INFO', 'Fetching current Cloudflare DNS record...');
    const currentRecord = await getCloudflareRecord(
      cfZoneId,
      cfRecordName,
      cfApiToken
    );

    if (currentRecord === null) {
      addLog('ERROR', 'Failed to fetch Cloudflare record');
      return { success: false, error: 'Cloudflare API error', log };
    }

    // Step 3: Create or update record
    if (!currentRecord.id) {
      addLog('INFO', 'DNS record not found. Creating new AAAA record...');
      const created = await createCloudflareRecord(
        cfZoneId,
        cfRecordName,
        ipv6Address,
        cfApiToken
      );

      if (created) {
        addLog('INFO', `Successfully created DNS record: ${cfRecordName} -> ${ipv6Address}`);
        return { success: true, action: 'created', ipv6: ipv6Address, log };
      } else {
        addLog('ERROR', 'Failed to create DNS record');
        return { success: false, error: 'Create failed', log };
      }
    }

    // Check if update is needed
    if (currentRecord.content === ipv6Address) {
      addLog('INFO', `DNS record is already up to date (${ipv6Address})`);
      return { success: true, action: 'no_change', ipv6: ipv6Address, log };
    }

    addLog('INFO', `Current IP: ${currentRecord.content}`);
    addLog('INFO', `New IP: ${ipv6Address}`);
    addLog('INFO', 'Updating Cloudflare DNS record...');

    const updated = await updateCloudflareRecord(
      cfZoneId,
      currentRecord.id,
      cfRecordName,
      ipv6Address,
      cfApiToken
    );

    if (updated) {
      addLog('INFO', `Successfully updated DNS record: ${cfRecordName} -> ${ipv6Address}`);
      return { 
        success: true, 
        action: 'updated', 
        oldIp: currentRecord.content,
        newIp: ipv6Address, 
        log 
      };
    } else {
      addLog('ERROR', 'Failed to update DNS record');
      return { success: false, error: 'Update failed', log };
    }

  } catch (error) {
    addLog('ERROR', `Unexpected error: ${error.message}`);
    return { success: false, error: error.message, log };
  }
}

/**
 * Query IPv6 address using Cloudflare DNS over HTTPS
 */
async function queryIPv6(hostname) {
  try {
    const response = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${hostname}&type=AAAA`,
      {
        headers: { 'Accept': 'application/dns-json' }
      }
    );

    if (!response.ok) {
      console.error('DNS query failed:', response.status);
      return null;
    }

    const data = await response.json();
    
    if (!data.Answer || data.Answer.length === 0) {
      console.error('No AAAA records found');
      return null;
    }

    // Get the first AAAA record
    const ipv6 = data.Answer.find(record => record.type === 28)?.data;
    
    if (!ipv6 || !isValidIPv6(ipv6)) {
      console.error('Invalid IPv6 address:', ipv6);
      return null;
    }

    return ipv6;
  } catch (error) {
    console.error('DNS query error:', error);
    return null;
  }
}

/**
 * Validate IPv6 address format
 */
function isValidIPv6(address) {
  const ipv6Regex = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))$/;
  return ipv6Regex.test(address);
}

/**
 * Get existing Cloudflare DNS record
 */
async function getCloudflareRecord(zoneId, recordName, apiToken) {
  try {
    const url = `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records?type=AAAA&name=${recordName}`;
    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${apiToken}`,
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) {
      console.error('Cloudflare API error:', response.status);
      return null;
    }

    const data = await response.json();

    if (!data.success) {
      console.error('Cloudflare API error:', data.errors);
      return null;
    }

    return data.result[0] || {};
  } catch (error) {
    console.error('Failed to get Cloudflare record:', error);
    return null;
  }
}

/**
 * Create new Cloudflare DNS record
 */
async function createCloudflareRecord(zoneId, recordName, ipv6Address, apiToken) {
  try {
    const url = `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        type: 'AAAA',
        name: recordName,
        content: ipv6Address,
        ttl: 120,
        proxied: false
      })
    });

    if (!response.ok) {
      console.error('Failed to create record:', response.status);
      return false;
    }

    const data = await response.json();
    return data.success;
  } catch (error) {
    console.error('Create record error:', error);
    return false;
  }
}

/**
 * Update existing Cloudflare DNS record
 */
async function updateCloudflareRecord(zoneId, recordId, recordName, ipv6Address, apiToken) {
  try {
    const url = `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records/${recordId}`;
    const response = await fetch(url, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${apiToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        type: 'AAAA',
        name: recordName,
        content: ipv6Address,
        ttl: 120,
        proxied: false
      })
    });

    if (!response.ok) {
      console.error('Failed to update record:', response.status);
      return false;
    }

    const data = await response.json();
    return data.success;
  } catch (error) {
    console.error('Update record error:', error);
    return false;
  }
}
