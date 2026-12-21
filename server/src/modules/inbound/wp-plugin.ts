import JSZip from 'jszip';

/**
 * The WordPress plugin "CRM Forms": sends every Contact Form 7 submission to this CRM.
 * Built per workspace with the CRM address and form key filled in, zipped for Plugins → Add New → Upload.
 * The address and key can still be changed in WordPress under Settings → CRM Forms.
 */
const phpString = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

export function pluginPhp(endpoint: string, key: string) {
  return `<?php
/**
 * Plugin Name: CRM Forms
 * Description: Sends every Contact Form 7 submission to your CRM as a lead. Settings → CRM Forms.
 * Version: 1.0.0
 * Requires PHP: 7.4
 */

if (!defined('ABSPATH')) {
    exit;
}

const CRM_FORMS_DEFAULT_ENDPOINT = ${phpString(endpoint)};
const CRM_FORMS_DEFAULT_KEY = ${phpString(key)};

function crm_forms_option($name, $default) {
    $value = get_option($name);
    return ($value === false || $value === '') ? $default : $value;
}

/** Send one submission. Returns [ok, message]. */
function crm_forms_send($form_title, $fields, $page) {
    $endpoint = crm_forms_option('crm_forms_endpoint', CRM_FORMS_DEFAULT_ENDPOINT);
    $key = crm_forms_option('crm_forms_key', CRM_FORMS_DEFAULT_KEY);
    $response = wp_remote_post($endpoint, array(
        'timeout' => 8,
        'headers' => array('Content-Type' => 'application/json', 'X-CRM-Key' => $key),
        'body' => wp_json_encode(array('form' => $form_title, 'page' => $page, 'fields' => $fields)),
    ));
    if (is_wp_error($response)) {
        return array(false, $response->get_error_message());
    }
    $code = wp_remote_retrieve_response_code($response);
    if ($code >= 200 && $code < 300) {
        return array(true, 'Sent');
    }
    $body = json_decode(wp_remote_retrieve_body($response), true);
    $message = isset($body['error']['message']) ? $body['error']['message'] : 'HTTP ' . $code;
    return array(false, $message);
}

/** After Contact Form 7 has sent its email, pass the submission to the CRM. */
add_action('wpcf7_mail_sent', function ($contact_form) {
    if (!class_exists('WPCF7_Submission')) {
        return;
    }
    $submission = WPCF7_Submission::get_instance();
    if (!$submission) {
        return;
    }
    $fields = array();
    foreach ($submission->get_posted_data() as $name => $value) {
        if (strpos($name, '_') === 0) {
            continue; // hidden fields added by Contact Form 7
        }
        $fields[$name] = is_array($value) ? implode(', ', array_map('strval', $value)) : (string) $value;
    }
    $page = (string) $submission->get_meta('url');
    list($ok, $message) = crm_forms_send($contact_form->title(), $fields, $page);
    update_option('crm_forms_last', array('time' => current_time('mysql'), 'ok' => $ok, 'message' => $message, 'form' => $contact_form->title()), false);
});

/** Settings → CRM Forms */
add_action('admin_menu', function () {
    add_options_page('CRM Forms', 'CRM Forms', 'manage_options', 'crm-forms', 'crm_forms_settings_page');
});

add_action('admin_init', function () {
    register_setting('crm_forms', 'crm_forms_endpoint', array('sanitize_callback' => 'esc_url_raw'));
    register_setting('crm_forms', 'crm_forms_key', array('sanitize_callback' => 'sanitize_text_field'));
});

function crm_forms_settings_page() {
    if (!current_user_can('manage_options')) {
        return;
    }
    $test = null;
    if (isset($_POST['crm_forms_test']) && check_admin_referer('crm_forms_test')) {
        $test = crm_forms_send('Test from WordPress', array(
            'your-name' => 'Test Lead',
            'your-email' => 'test-lead@example.com',
            'your-message' => 'This is a test submission from the CRM Forms plugin. You can delete this contact.',
        ), home_url('/'));
    }
    $last = get_option('crm_forms_last');
    $cf7 = class_exists('WPCF7_ContactForm');
    ?>
    <div class="wrap">
        <h1>CRM Forms</h1>
        <p>Every <strong>Contact Form 7</strong> submission on this site is sent to your CRM as a lead.
           Fields named like name, email, phone, company or message are recognised automatically; anything else is kept in a note.</p>
        <?php if (!$cf7) : ?>
            <div class="notice notice-warning"><p>Contact Form 7 is not active on this site.</p></div>
        <?php endif; ?>
        <?php if ($test !== null) : ?>
            <div class="notice <?php echo $test[0] ? 'notice-success' : 'notice-error'; ?>"><p>
                <?php echo $test[0] ? 'Test lead sent. Look for "Test Lead" in the CRM contacts.' : 'Could not reach the CRM: ' . esc_html($test[1]); ?>
            </p></div>
        <?php endif; ?>
        <form method="post" action="options.php">
            <?php settings_fields('crm_forms'); ?>
            <table class="form-table" role="presentation">
                <tr>
                    <th scope="row"><label for="crm_forms_endpoint">CRM address</label></th>
                    <td><input type="url" class="large-text" id="crm_forms_endpoint" name="crm_forms_endpoint"
                               value="<?php echo esc_attr(crm_forms_option('crm_forms_endpoint', CRM_FORMS_DEFAULT_ENDPOINT)); ?>"></td>
                </tr>
                <tr>
                    <th scope="row"><label for="crm_forms_key">Form key</label></th>
                    <td><input type="password" class="regular-text" id="crm_forms_key" name="crm_forms_key" autocomplete="off"
                               value="<?php echo esc_attr(crm_forms_option('crm_forms_key', CRM_FORMS_DEFAULT_KEY)); ?>">
                        <p class="description">From the CRM: Settings → Website forms.</p></td>
                </tr>
            </table>
            <?php submit_button('Save'); ?>
        </form>
        <form method="post">
            <?php wp_nonce_field('crm_forms_test'); ?>
            <input type="hidden" name="crm_forms_test" value="1">
            <?php submit_button('Send a test lead', 'secondary', 'submit', false); ?>
        </form>
        <?php if ($last) : ?>
            <p><strong>Last submission:</strong> <?php echo esc_html($last['time'] . ' · ' . $last['form'] . ' · ' . ($last['ok'] ? 'sent to CRM' : 'failed: ' . $last['message'])); ?></p>
        <?php endif; ?>
    </div>
    <?php
}
`;
}

export async function pluginZip(endpoint: string, key: string) {
  const zip = new JSZip();
  zip.file('crm-forms/crm-forms.php', pluginPhp(endpoint, key));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
